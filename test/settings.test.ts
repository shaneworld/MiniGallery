import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { makeApp } from '../server/app.ts'
import { openStore } from '../server/store.ts'

test('拒绝将非空目录用作新图库，发布偏好独立持久化', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-settings-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'library')
  const blog = join(dir, '我的站点')
  mkdirSync(blog)
  writeFileSync(join(blog, 'hugo.yaml'), 'title: Test')
  assert.throws(() => openStore(blog))
  assert.equal(existsSync(join(blog, 'database')), false)
  const app = makeApp(root)
  const headers = { host: '127.0.0.1:8760', 'x-minigallery': '1' }
  const payload = { blog, profile: 'standard', prefix: 'gallery/' }
  try {
    const initial = (await app.inject({ url: '/api/library', headers })).json()
    assert.equal(initial.preferences.prefix, '/gallery/')
    assert.equal(initial.remote, undefined)
    const update = (data: object) =>
      app.inject({
        method: 'PUT',
        headers,
        url: '/api/preferences',
        payload: data,
      })
    for (const bad of [
      { blog: dir },
      { blog: 'relative' },
      { profile: 'other' },
      { prefix: 'http://example.org' },
    ]) {
      assert.equal((await update({ ...payload, ...bad })).statusCode, 400)
    }
    assert.deepEqual((await update(payload)).json().preferences, payload)
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          headers,
          url: '/api/connection/disable',
        })
      ).statusCode,
      400,
    )
  } finally {
    await app.close()
  }
  const reopened = makeApp(root)
  try {
    assert.deepEqual(
      (await reopened.inject({ url: '/api/library', headers })).json()
        .preferences,
      payload,
    )
  } finally {
    await reopened.close()
  }
})
