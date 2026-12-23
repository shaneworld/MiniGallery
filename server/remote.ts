import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SyncChange, SyncPlan, SyncItem, Photo } from '../src/model.ts'
import { Invalid, type openStore } from './store.ts'

const validKey =
  /^[0-9]{4}\/(?:0[1-9]|1[0-2])\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.webp$/
const validHash = /^[0-9a-f]{64}$/
type Store = ReturnType<typeof openStore>
export interface Remote {
  base: string
  list(): Promise<Record<string, string>>
  send(change: SyncChange, data?: Buffer): Promise<void>
}

export function configuredRemote(): Remote | undefined {
  const dir = join(homedir(), '.config/minigallery')
  const config = join(dir, 'remote.json')
  if (!existsSync(config)) return
  const { host } = JSON.parse(readFileSync(config, 'utf8'))
  if (typeof host !== 'string' || !/^[a-z0-9][a-z0-9.-]*$/i.test(host))
    throw new Invalid('请检查远端地址')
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
        (err, stdout) => {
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
    base: 'https://' + host + '/gallery/',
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
    !key.endsWith('/' + p.id + '.webp') ||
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
    items.push({ key, title: key, hash, state: 'remote' })
  return { base: remote.base, items }
}

export async function syncOne(
  store: Store,
  remote: Remote,
  change: SyncChange,
) {
  const { op, key, hash } = change || {}
  if (
    typeof key !== 'string' ||
    !validKey.test(key) ||
    typeof hash !== 'string' ||
    !validHash.test(hash)
  )
    throw new Invalid('同步参数有误')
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
  } else if (op === 'withdraw' && !row) {
    await remote.send({ op, key, hash })
  } else throw new Invalid('发布状态已变化，请刷新')
  return { ok: true }
}
