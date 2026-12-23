import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openStore } from '../server/store.ts'
import { planSync, syncOne, type Remote } from '../server/remote.ts'
import { markdown } from '../src/model.ts'

test('同步只发送已发布的 WebP，跳过一致项，拒绝过期请求和损坏副本', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'mg-cloud-'))
  const store = openStore(root)
  t.after(() => {
    store.db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const data = await sharp({
    create: { width: 4, height: 8, channels: 3, background: '#335577' },
  })
    .jpeg()
    .withMetadata()
    .toBuffer()
  const { photo } = await store.ingest(data, '海.jpg')
  const files: Record<string, string> = {}
  let sent = 0
  const remote: Remote = {
    base: 'https://example.org/gallery/',
    async list() {
      return files
    },
    async send({ op, key, hash }, bytes) {
      sent++
      if (op === 'put') {
        assert.equal((await sharp(bytes).metadata()).format, 'webp')
        assert.equal((await sharp(bytes).metadata()).exif, undefined)
        files[key] = hash
      } else {
        assert.equal(op, 'withdraw')
        assert.equal(hash, files[key])
        delete files[key]
      }
    },
  }
  const plan = async () => (await planSync(store, remote)).items
  assert.deepEqual(await plan(), [])
  await store.publish([photo.id])
  const [item] = await plan()
  assert.equal(item.state, 'new')
  const { hash, key } = item
  const put = { op: 'put' as const, key, hash }
  const withdraw = { op: 'withdraw' as const, key, hash }
  assert.equal(
    markdown(store.get(photo.id), remote.base),
    '![海](' + remote.base + key + ')',
  )
  await assert.rejects(syncOne(store, remote, { ...put, key: '../private' }))
  await assert.rejects(syncOne(store, remote, { ...put, hash: '0'.repeat(64) }))
  await syncOne(store, remote, put)
  assert.equal((await plan())[0].state, 'same')
  await syncOne(store, remote, withdraw)
  assert.equal(store.get(photo.id).published, key)
  assert.equal((await plan())[0].state, 'new')
  await syncOne(store, remote, put)
  assert.equal((await plan())[0].state, 'same')
  files[key] = '1'.repeat(64)
  assert.equal((await plan())[0].state, 'conflict')
  files[key] = hash
  writeFileSync(join(root, 'published', key), Buffer.alloc(photo.webBytes))
  assert.equal((await plan())[0].state, 'conflict')
  await assert.rejects(syncOne(store, remote, put))
  store.apply([photo.id], 'withdraw')
  await assert.rejects(syncOne(store, remote, put))
  assert.equal((await plan())[0].state, 'remote')
  await syncOne(store, remote, withdraw)
  assert.deepEqual(await plan(), [])
  assert.equal(sent, 4)
})
