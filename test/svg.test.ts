import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { makeApp } from '../server/app.ts'
import { openStore } from '../server/store.ts'
import { exportBlog } from '../server/export.ts'
import { connection, planSync, syncOne } from '../server/remote.ts'
import { markdown } from '../src/model.ts'

test('SVG 矢量副本、缩略图、Hugo 导出与同步', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-svg-'))
  const store = openStore(dir)
  t.after(() => {
    store.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const svg = (body: string) =>
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">' +
        body +
        '</svg>',
    )
  const raw = svg(
    '<metadata>hidden</metadata><!--comment--><style>:root{--ink:#123}@media(prefers-color-scheme:dark){:root{--ink:#fff}}</style><path d="M0 0h10v10z" fill="var(--ink)"/><text>示例</text>',
  )
  for (const s of [
    '<script/>',
    '<g onclick="bad"/>',
    '<foreignObject/>',
    '<use href="https://example.org"/>',
    '<style>@import "https://example.org"</style>',
    '<rect fill="url(https://example.org)"/>',
    '<animate/>',
  ])
    await assert.rejects(store.ingest(svg(s), 'bad.svg'))
  await assert.rejects(
    store.ingest(Buffer.from('<!DOCTYPE svg>' + raw.toString()), 'bad.svg'),
  )
  const { photo } = await store.ingest(raw, '示例.svg')
  assert.equal(photo.format, 'svg')
  assert.deepEqual(readFileSync(store.paths(photo).original), raw)
  assert.equal(
    (await sharp(store.paths(photo).thumb).metadata()).format,
    'webp',
  )
  await store.publish([photo.id], 'standard')
  const p = store.get(photo.id)
  const key = p.published!
  assert.match(markdown(p), /\.svg\)$/)
  const data = readFileSync(join(dir, 'published', key))
  assert.match(data.toString(), /示例/)
  assert.doesNotMatch(data.toString(), /hidden|comment/)
  writeFileSync(join(dir, 'hugo.toml'), '')
  exportBlog(store, dir)
  assert.deepEqual(readFileSync(join(dir, 'static/gallery', key)), data)
  const remote = {
    base: 'https://example.org/',
    target: 'configured',
    list: async () => ({}),
    send: async (_: unknown, bytes?: Buffer) => assert.deepEqual(bytes, data),
  }
  const plan = await planSync(store, remote)
  const change = { op: 'put' as const, key, hash: plan.items[0].hash }
  await assert.rejects(syncOne(store, remote, change))
  await syncOne(store, remote, { ...change, target: plan.target })
  const app = makeApp(dir)
  try {
    const headers = { host: '127.0.0.1:8760', 'x-minigallery': '1' }
    for (const url of ['/gallery/' + key, '/api/media/' + photo.id + '/web']) {
      const r = await app.inject({ url, headers })
      assert.match(String(r.headers['content-type']), /^image\/svg\+xml/)
      assert.match(String(r.headers['content-security-policy']), /sandbox/)
      assert.deepEqual(r.rawPayload, data)
    }
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/connection',
          headers,
          payload: { settings: { host: 'example.org' }, save: true },
        })
      ).statusCode,
      400,
    )
  } finally {
    await app.close()
  }
})
test('服务器配置兼容旧格式，分离 SSH 与 HTTPS 地址', () => {
  assert.deepEqual(connection({ host: 'example.org' }), {
    host: 'example.org',
    port: 22,
    base: 'https://example.org/gallery/',
  })
  assert.equal(
    connection({
      host: 'upload.example.org',
      port: 2222,
      base: 'https://img.example.org',
    }).base,
    'https://img.example.org/',
  )
  for (const host of [
    '-o',
    'root@example.org',
    'https://example.org',
    'host name',
  ])
    assert.throws(() => connection({ host }))
  for (const base of [
    'http://example.org',
    'https://example.org/../',
    'https://user:secret@example.org',
    'javascript:foo',
  ])
    assert.throws(() => connection({ host: 'example.org', base }))
  assert.throws(() => connection({ host: 'example.org', port: 65536 }))
})
