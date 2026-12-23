import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  existsSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openStore } from '../server/store.ts'
import { makeApp } from '../server/app.ts'
import { markdown } from '../src/model.ts'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'mg-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const bytes = await sharp({
  create: { width: 2000, height: 1000, channels: 3, background: '#336655' },
})
  .jpeg()
  .withMetadata({ orientation: 6 })
  .toBuffer()
test('原图、方向、隐私、去重与回收站', async (t) => {
  const root = fixture(t)
  const s = openStore(root)
  try {
    await assert.rejects(s.ingest(Buffer.from('<svg/>'), 'x.jpg'))
    const { photo } = await s.ingest(bytes, '山.jpg')
    const { id } = photo
    assert.equal((await s.ingest(bytes, '另一张.jpg')).duplicate, true)
    assert.deepEqual(readFileSync(s.paths(photo).original), bytes)
    const meta = await sharp(s.paths(photo).web).metadata()
    assert.deepEqual(
      [meta.width, meta.height, meta.format, meta.exif],
      [800, 1600, 'webp', undefined],
    )
    s.album('旅行')
    s.edit(id, {
      title: '山',
      tags: '雪，雪,风',
      album: s.library().albums[0].id,
    })
    assert.equal(s.get(id).tags, '雪, 风')
    s.removeAlbum(s.library().albums[0].id)
    assert.equal(s.get(id).album, null)
    s.apply([id], 'trash')
    await assert.rejects(s.ingest(bytes, '山.jpg'))
    assert.throws(() => s.apply([id], 'publish'))
    s.apply([id], 'restore')
    assert.throws(() => s.apply([id], 'purge'))
    s.apply([id], 'trash')
    s.apply([id], 'purge')
    assert.ok(Object.values(s.paths(photo)).every((path) => !existsSync(path)))
  } finally {
    s.db.close()
  }
})
test('同源访问与本地发布、重启、导出、撤回', async (t) => {
  const root = fixture(t)
  const blog = join(root, 'blog')
  mkdirSync(blog)
  writeFileSync(join(blog, 'hugo.toml'), '')
  const s = openStore(root)
  const { photo } = await s.ingest(bytes, '风景.jpg')
  const ids = [photo.id]
  assert.throws(() => markdown(photo))
  s.apply(ids, 'publish')
  assert.throws(() => s.apply(ids, 'trash'))
  const p = s.get(photo.id)
  const url = '/gallery/' + p.published
  assert.equal(markdown(p), '![风景](' + url.slice(1) + ')')
  s.db.close()
  const app = makeApp(root, 8760, blog)
  const headers = { host: '127.0.0.1:8760', 'x-minigallery': '1' }
  const post = (url: string, payload: object) =>
    app.inject({ method: 'POST', url, headers, payload })
  try {
    for (const denied of [
      { ...headers, host: 'example.org' },
      { ...headers, origin: 'https://example.org' },
      { host: headers.host },
    ]) {
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/export',
            headers: denied,
            payload: { ids },
          })
        ).statusCode,
        403,
      )
    }
    const served = await app.inject({ url, headers })
    assert.equal(served.statusCode, 200)
    assert.equal((await post('/api/export', { ids })).json().copied, 1)
    assert.equal((await post('/api/export', { ids })).json().copied, 0)
    const dest = join(blog, 'static', url)
    assert.deepEqual(readFileSync(dest), served.rawPayload)
    writeFileSync(dest, 'existing')
    assert.equal((await post('/api/export', { ids })).statusCode, 400)
    assert.equal(
      (await post('/api/actions', { ids, action: 'withdraw' })).statusCode,
      200,
    )
    assert.equal((await app.inject({ url, headers })).statusCode, 404)
    assert.equal((await post('/api/export', { ids })).statusCode, 400)
    assert.equal(readFileSync(dest, 'utf8'), 'existing')
    assert.equal(existsSync(join(root, 'published', p.published!)), false)
  } finally {
    await app.close()
  }
})
