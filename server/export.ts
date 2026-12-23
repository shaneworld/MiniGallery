import {
  copyFileSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  lstatSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { digest, Invalid, type openStore } from './store.ts'

export function exportBlog(
  store: ReturnType<typeof openStore>,
  target: string,
  ids?: string[],
) {
  if (!existsSync(join(target, 'hugo.toml')))
    throw new Invalid('请指定含 hugo.toml 的本地博客目录')
  if (
    ids !== undefined &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => typeof id !== 'string'))
  )
    throw new Invalid('请选择已发布图片')
  const photos = ids
    ? [...new Set(ids)].map(store.get)
    : store.library().photos.filter((p) => p.published && !p.deleted)
  const files = photos.map((p) => {
    const key = p.published
    if (
      p.deleted ||
      !key ||
      !/^\d{4}\/\d{2}\/[a-f0-9-]+\.(?:webp|svg)$/.test(key)
    )
      throw new Invalid('图片尚未发布或已撤回')
    const source = join(store.root, 'published', key)
    if (!lstatSync(source).isFile()) throw new Invalid('发布文件异常')
    let dir = target
    for (const part of ['static', 'gallery', ...dirname(key).split('/')]) {
      dir = join(dir, part)
      const stat = lstatSync(dir, { throwIfNoEntry: false })
      if (stat && !stat.isDirectory())
        throw new Invalid('博客图片目录不可用，请检查符号链接')
    }
    const destination = join(target, 'static/gallery', key)
    const existing = lstatSync(destination, { throwIfNoEntry: false })
    if (existing && !existing.isFile())
      throw new Invalid('导出目标不是普通文件')
    const previous = existing ? digest(readFileSync(destination)) : null
    const current = digest(readFileSync(source))
    if (current !== digest(readFileSync(store.paths(p).web)))
      throw new Invalid('本地发布副本异常')
    if (previous && previous !== current && !store.knownVersion(p.id, previous))
      throw new Invalid('存在不同的同名文件，已停止导出')
    return { source, destination, previous, current }
  })
  let copied = 0
  for (const { source, destination, previous, current } of files) {
    if (previous === current) continue
    mkdirSync(dirname(destination), { recursive: true })
    if (previous) {
      const temp = destination + '.tmp-' + randomUUID()
      try {
        copyFileSync(source, temp, constants.COPYFILE_EXCL)
        if (
          !lstatSync(destination).isFile() ||
          digest(readFileSync(destination)) !== previous
        )
          throw new Invalid('导出目标发生变化')
        renameSync(temp, destination)
      } finally {
        rmSync(temp, { force: true })
      }
    } else copyFileSync(source, destination, constants.COPYFILE_EXCL)
    copied++
  }
  return { copied, total: photos.length }
}
