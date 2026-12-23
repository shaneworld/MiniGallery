import { execFile } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import {
  writeFileSync,
  renameSync,
  rmSync,
  mkdirSync,
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  Connection,
  SyncChange,
  SyncPlan,
  SyncItem,
  Photo,
} from '../src/model.ts'
import { Invalid, type openStore } from './store.ts'

const validKey =
  /^[0-9]{4}\/(?:0[1-9]|1[0-2])\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:webp|svg)$/
const validHash = /^[0-9a-f]{64}$/
type Store = ReturnType<typeof openStore>
export interface Remote {
  connection?: Connection
  target?: string
  base: string
  list(): Promise<Record<string, string>>
  send(change: SyncChange, data?: Buffer): Promise<void>
}

const dir = join(homedir(), '.config/minigallery')
const config = join(dir, 'remote.json')
export function connection(input: Partial<Connection>): Connection {
  const host =
    typeof input?.host === 'string' ? input.host.trim().toLowerCase() : ''
  if (
    !host ||
    host.length > 253 ||
    !host
      .split('.')
      .every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
  )
    throw new Invalid('SSH 地址请填写 IPv4 或主机名，不含协议和路径')
  const port = input.port === undefined ? 22 : input.port
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Invalid('SSH 端口应为 1 到 65535')
  const base =
    input.base === undefined || input.base === ''
      ? 'https://' + host + '/gallery/'
      : input.base
  if (
    typeof base !== 'string' ||
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9._~-]*)*$/i.test(base) ||
    !URL.canParse(base) ||
    base.split('/').some((x) => x === '..' || x === '.')
  )
    throw new Invalid('请填写 HTTPS 图片前缀，不含参数、片段或凭据')
  return { host, port, base: new URL(base).href.replace(/\/+$/, '') + '/' }
}
export function saveConnection(settings: Connection, enabled = true) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = config + '.' + randomUUID()
  try {
    writeFileSync(
      tmp,
      JSON.stringify({ ...settings, enabled }, null, 2) + '\n',
      {
        mode: 0o600,
        flag: 'wx',
      },
    )
    renameSync(tmp, config)
  } finally {
    rmSync(tmp, { force: true })
  }
}
export function savedConnection() {
  if (!existsSync(config)) return
  try {
    const data = JSON.parse(readFileSync(config, 'utf8'))
    return { settings: connection(data), enabled: data.enabled !== false }
  } catch {
    console.error('服务器配置无效，请在图库设置中重新填写')
    return
  }
}
export function configuredRemote(): Remote | undefined {
  const saved = savedConnection()
  return saved?.enabled ? sshRemote(saved.settings) : undefined
}
export function sshRemote(settings: Connection): Remote {
  const { host, port, base } = settings
  function call(
    header: SyncChange | { op: 'list' },
    data?: Buffer,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const fail = () =>
        reject(new Invalid('远端请求失败，请检查连接并刷新同步状态'))
      const child = execFile(
        '/usr/bin/ssh',
        [
          '-T',
          '-p',
          String(port),
          '-F',
          '/dev/null',
          '-o',
          'BatchMode=yes',
          '-o',
          'IdentitiesOnly=yes',
          '-o',
          'StrictHostKeyChecking=yes',
          '-o',
          'ConnectTimeout=8',
          '-o',
          'UserKnownHostsFile=' + join(dir, 'known_hosts'),
          '-i',
          join(dir, 'upload'),
          'minigallery@' + host,
        ],
        { timeout: 90000, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (
            err &&
            /Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(
              stderr,
            )
          )
            return reject(
              new Invalid('主机密钥未验证或已变更，请核对专用 known_hosts'),
            )
          if (err && /permission denied|identity file/i.test(stderr))
            return reject(
              new Invalid('SSH 身份验证失败，请检查专用上传密钥和服务器授权'),
            )
          if (err) return fail()
          try {
            resolve(JSON.parse(stdout))
          } catch {
            fail()
          }
        },
      )
      child.stdin?.on('error', fail)
      child.stdin?.write(JSON.stringify(header) + '\n')
      child.stdin?.end(data)
    })
  }
  return {
    base,
    connection: settings,
    target: randomUUID(),
    async list() {
      const result = await call({ op: 'list' })
      if (
        !result ||
        typeof result !== 'object' ||
        Array.isArray(result) ||
        Object.entries(result).some(
          ([key, h]) =>
            !validKey.test(key) || typeof h !== 'string' || !validHash.test(h),
        )
      )
        throw new Invalid('远端清单异常')
      return result as Record<string, string>
    },
    async send(change, data) {
      const reply = await call(change, data)
      if (
        !reply ||
        typeof reply !== 'object' ||
        !('ok' in reply) ||
        reply.ok !== true
      )
        throw new Invalid('远端未确认写入，请刷新')
    },
  }
}

function local(store: Store, p: Photo) {
  const key = p.published
  if (
    !key ||
    !validKey.test(key) ||
    !key.endsWith('/' + p.id + (p.format === 'svg' ? '.svg' : '.webp')) ||
    p.deleted
  )
    throw new Invalid('图片未发布')
  const file = join(store.root, 'published', key)
  const web = store.paths(p).web
  for (const path of [file, web]) {
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (
      !stat?.isFile() ||
      stat.size !== p.webBytes ||
      realpathSync(path) !==
        join(realpathSync(store.root), path.slice(store.root.length + 1))
    )
      throw new Invalid('副本异常，请检查或重新发布')
  }
  const data = readFileSync(file)
  if (!data.equals(readFileSync(web)))
    throw new Invalid('发布副本与衍生图不一致')
  return { data, hash: createHash('sha256').update(data).digest('hex') }
}
export async function planSync(
  store: Store,
  remote: Remote,
): Promise<SyncPlan> {
  const files = new Map(Object.entries(await remote.list()))
  const items: SyncItem[] = []
  for (const p of store.library().photos) {
    const key = p.published
    if (!key || p.deleted) continue
    const previous = files.get(key)
    files.delete(key)
    let hash = ''
    try {
      hash = local(store, p).hash
    } catch {
      /* Damaged copies must never be sent. */
    }
    items.push({
      key,
      id: p.id,
      title: p.title,
      bytes: p.webBytes,
      hash,
      state: !hash
        ? 'conflict'
        : !previous
          ? 'new'
          : previous === hash
            ? 'same'
            : store.knownVersion(p.id, previous)
              ? 'update'
              : 'conflict',
      previous,
    })
  }
  for (const [key, hash] of files)
    items.push({ key, title: key, hash, previous: hash, state: 'remote' })
  return { base: remote.base, target: remote.target, items }
}

export async function syncOne(
  store: Store,
  remote: Remote,
  change: SyncChange,
) {
  if (remote.target && change?.target !== remote.target)
    throw new Invalid('服务器配置已变化，请刷新同步状态')
  const { op, key, hash } = change || {}
  if (
    typeof key !== 'string' ||
    !validKey.test(key) ||
    typeof hash !== 'string' ||
    !validHash.test(hash)
  )
    throw new Invalid('同步参数有误')
  if (op === 'withdraw') {
    // The receiver compares the supplied remote digest under its file lock.
    // The local publication is independent and may already have changed.
    await remote.send({ op, key, hash })
    return { ok: true }
  }
  const row = store.db
    .prepare('SELECT id FROM photos WHERE published=? AND deleted IS NULL')
    .get(key)
  if ((op === 'put' || op === 'replace') && row) {
    const current = local(store, store.get(String(row.id)))
    if (current.hash !== hash || current.data.length > 16 * 1024 * 1024)
      throw new Invalid('图片有变化或超过 16 MiB，请刷新')
    if (op === 'replace') {
      const previous = change.previous
      if (
        !previous ||
        typeof previous !== 'string' ||
        !validHash.test(previous) ||
        previous === hash ||
        !store.knownVersion(String(row.id), previous)
      )
        throw new Invalid('无法确认旧版本，请刷新')
      await remote.send({ op, key, hash, previous }, current.data)
    } else await remote.send({ op, key, hash }, current.data)
  } else throw new Invalid('发布状态已变化，请刷新')
  return { ok: true }
}
