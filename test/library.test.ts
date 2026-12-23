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
      [1000, 2000, 'webp', undefined],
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
    await assert.rejects(s.publish([id]))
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
  const blog = join(fixture(t), 'blog')
  mkdirSync(blog)
  writeFileSync(join(blog, 'hugo.toml'), '')
  const s = openStore(root)
  const { photo } = await s.ingest(bytes, '风景.jpg')
  const ids = [photo.id]
  assert.throws(() => markdown(photo))
  await s.publish(ids)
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

test('四档画质从原图编码，历史版本可更新，重新发布保留路径', async (t) => {
  const { exportBlog } = await import('../server/export.ts')
  const { planSync, syncOne } = await import('../server/remote.ts')
  const root = fixture(t)
  const s = openStore(root)
  t.after(() => s.db.close())
  const original = await sharp({
    create: { width: 4000, height: 200, channels: 3, background: '#445588' },
  })
    .png()
    .toBuffer()
  const { photo: p } = await s.ingest(original, '测试.png')
  const ids = [p.id]
  assert.equal(p.webWidth, 3840)
  await assert.rejects(s.publish(ids, 'bad'))
  await s.publish(ids, 'standard')
  assert.equal(s.get(p.id).webWidth, 2560)
  const key = s.get(p.id).published!
  const blog = join(root, 'hugo')
  mkdirSync(blog)
  writeFileSync(join(blog, 'hugo.toml'), '')
  assert.equal(exportBlog(s, blog).copied, 1)
  const files: Record<string, string> = {}
  const remote = {
    base: 'https://example.org/',
    list: async () => files,
    send: async (req: import('../src/model.ts').SyncChange) => {
      assert.equal(req.previous, files[key])
      files[key] = req.hash
    },
  }
  const first = (await planSync(s, remote)).items[0]
  files[key] = first.hash
  await s.publish(ids)
  assert.equal(s.get(p.id).webWidth, 3840)
  const update = (await planSync(s, remote)).items[0]
  assert.equal(update.state, 'update')
  assert.equal(update.previous, first.hash)
  await assert.rejects(
    syncOne(s, remote, {
      op: 'replace',
      key,
      hash: update.hash,
      previous: '0'.repeat(64),
    }),
  )
  await syncOne(s, remote, {
    op: 'replace',
    key,
    hash: update.hash,
    previous: first.hash,
  })
  assert.equal((await planSync(s, remote)).items[0].state, 'same')
  assert.equal(exportBlog(s, blog).copied, 1)
  assert.equal(exportBlog(s, blog).copied, 0)
  await s.publish(ids, 'lossless')
  assert.equal(s.get(p.id).webWidth, 4000)
  assert.ok(
    (await sharp(s.paths(p).web).raw().toBuffer()).equals(
      await sharp(original).raw().toBuffer(),
    ),
  )
  await s.publish(ids, 'original')
  assert.equal(s.get(p.id).webWidth, 4000)
  assert.equal(s.get(p.id).published, key)
  assert.deepEqual(readFileSync(s.paths(p).original), original)
  const { photo: q } = await s.ingest(bytes, '另一张.jpg')
  await s.publish([q.id])
  const before = readFileSync(s.paths(p).web)
  writeFileSync(join(root, 'published', s.get(q.id).published!), 'changed')
  await assert.rejects(s.publish([p.id, q.id], 'standard'))
  assert.deepEqual(readFileSync(s.paths(p).web), before)
  assert.deepEqual(readFileSync(join(root, 'published', key)), before)
  assert.equal(s.get(p.id).profile, 'original')
})
