import {
  connection,
  sshRemote,
  saveConnection,
  savedConnection,
  configuredRemote,
  planSync,
  syncOne,
  type Remote,
} from './remote.ts'
import type { Connection, Preferences, SyncChange } from '../src/model.ts'
import { preferences } from './preferences.ts'
import { exportBlog } from './export.ts'
import Fastify, { type FastifyReply } from 'fastify'
import multipart from '@fastify/multipart'
import serve from '@fastify/static'
import { createReadStream, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Invalid, maxSize, openStore } from './store.ts'
import type { Action, Photo } from '../src/model.ts'

function imageType(res: FastifyReply, svg: boolean) {
  if (svg)
    return res
      .type('image/svg+xml')
      .header(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      )
  return res.type('image/webp')
}
export function makeApp(
  root?: string,
  port = 8760,
  blog?: string,
  remote: Remote | undefined = root || process.env.MINIGALLERY_ROOT
    ? undefined
    : configuredRemote(),
) {
  const store = openStore(root)
  const prefs = preferences(store, blog)
  const library = () => ({
    ...store.library(),
    remote: remote?.base,
    preferences: prefs.get(),
  })
  const app = Fastify({ bodyLimit: 512 * 1024 })
  const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port])
  app.addHook('onClose', async () => store.db.close())
  app.addHook('onRequest', async (req, res) => {
    res
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'no-store')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      )
    if (
      !hosts.has(req.host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.host) ||
      req.headers['sec-fetch-site'] === 'cross-site' ||
      (!['GET', 'HEAD'].includes(req.method) &&
        req.headers['x-minigallery'] !== '1')
    ) {
      return res.code(403).send({ error: '仅允许本机同源访问' })
    }
  })
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, res) => {
    if (err instanceof Invalid)
      return res.code(400).send({ error: err.message })
    if (err.statusCode === 413)
      return res.code(413).send({ error: '单张图片不得超过 40 MB' })
    if (err.statusCode && err.statusCode < 500)
      return res.code(err.statusCode).send({ error: '请求无效' })
    console.error(err)
    return res.code(500).send({ error: '操作失败，请检查本地存储及服务日志' })
  })
  app.register(multipart, { limits: { files: 1, fileSize: maxSize, parts: 2 } })
  const dist = resolve(import.meta.dirname, '../dist')
  if (existsSync(dist)) app.register(serve, { root: dist, cacheControl: false })
  app.put<{ Body: Preferences }>('/api/preferences', async (req) => {
    prefs.save(req.body)
    return library()
  })
  app.post<{ Body: { ids: string[]; blog?: string } }>(
    '/api/export',
    async (req) => {
      const target = prefs.get().blog
      if (req.body?.blog !== undefined && req.body.blog !== target)
        throw new Invalid('导出目录已更改，请刷新图库')
      return exportBlog(store, target, req.body?.ids ?? [])
    },
  )
  app.get('/api/library', async () => library())
  const configurable = !root && !process.env.MINIGALLERY_ROOT
  app.get('/api/connection', async () => ({
    configurable,
    enabled: !!remote,
    settings:
      remote?.connection ??
      (configurable ? savedConnection()?.settings : undefined),
  }))
  app.post('/api/connection/disable', async () => {
    if (!configurable || !remote?.connection)
      throw new Invalid('此图库没有启用服务器连接')
    saveConnection(remote.connection, false)
    remote = undefined
    return { enabled: false }
  })
  app.post<{ Body: { settings: Connection; save: boolean } }>(
    '/api/connection',
    async (req) => {
      if (!configurable) throw new Invalid('独立测试图库已停用服务器设置')
      const settings = connection(req.body?.settings)
      const candidate = sshRemote(settings)
      const count = Object.keys(await candidate.list()).length
      if (req.body.save === true) {
        saveConnection(settings)
        remote = candidate
      }
      return { settings, count }
    },
  )
  app.post('/api/sync/plan', async () => {
    if (!remote) throw new Invalid('未配置公网同步')
    return planSync(store, remote)
  })
  app.post<{ Body: SyncChange }>('/api/sync', async (req) => {
    if (!remote) throw new Invalid('未配置公网同步')
    return syncOne(store, remote, req.body)
  })
  app.post<{ Querystring: { album?: string } }>('/api/upload', async (req) => {
    const file = await req.file()
    if (!file) throw new Invalid('请选择文件')
    return store.ingest(await file.toBuffer(), file.filename, req.query.album)
  })
  app.post<{ Body: { name: string; id?: string } }>(
    '/api/albums',
    async (req) => {
      store.album(req.body.name, req.body.id)
      return library()
    },
  )
  app.delete<{ Params: { id: string } }>('/api/albums/:id', async (req) => {
    store.removeAlbum(req.params.id)
    return library()
  })
  app.patch<{ Params: { id: string }; Body: Partial<Photo> }>(
    '/api/photos/:id',
    async (req) => {
      store.edit(req.params.id, req.body)
      return library()
    },
  )
  app.post<{ Body: { ids: string[]; action: Action; value?: unknown } }>(
    '/api/actions',
    async (req) => {
      if (req.body.action === 'publish')
        await store.publish(req.body.ids, req.body.value ?? prefs.get().profile)
      else store.apply(req.body.ids, req.body.action, req.body.value)
      return library()
    },
  )
  app.get<{ Params: { id: string; kind: string } }>(
    '/api/media/:id/:kind',
    async (req, res) => {
      const { id, kind } = req.params
      if (!['thumb', 'web', 'original'].includes(kind))
        return res.code(404).send()
      const p = store.get(id)
      if (kind === 'original') {
        res
          .header(
            'Content-Disposition',
            "attachment; filename*=UTF-8''" + encodeURIComponent(p.name),
          )
          .type('application/octet-stream')
      } else imageType(res, kind === 'web' && p.format === 'svg')
      return res.send(
        createReadStream(store.paths(p)[kind as 'thumb' | 'web' | 'original']),
      )
    },
  )
  app.get<{ Params: { '*': string } }>('/gallery/*', async (req, res) => {
    const key = req.params['*']
    if (
      !store.db
        .prepare('SELECT 1 FROM photos WHERE published=? AND deleted IS NULL')
        .get(key)
    )
      return res.code(404).send()
    return imageType(res, key.endsWith('.svg')).send(
      createReadStream(join(store.root, 'published', key)),
    )
  })
  return app
}
