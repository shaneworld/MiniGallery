import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, isAbsolute } from 'node:path'
import { profiles, type Preferences } from '../src/model.ts'
import { Invalid, type openStore } from './store.ts'

type Store = ReturnType<typeof openStore>
export function checkBlog(target: string) {
  if (
    !['hugo', 'config'].some((name) =>
      ['toml', 'yaml', 'yml', 'json'].some((ext) =>
        lstatSync(join(target, name + '.' + ext), {
          throwIfNoEntry: false,
        })?.isFile(),
      ),
    )
  )
    throw new Invalid(
      '请选择含 hugo.toml、hugo.yaml 或同类配置文件的 Hugo 项目目录',
    )
}
export function preferences(
  store: Store,
  defaultBlog = join(homedir(), 'Blog'),
) {
  store.db.exec(`CREATE TABLE IF NOT EXISTS preferences(
 id INTEGER PRIMARY KEY CHECK(id=1), blog TEXT NOT NULL, profile TEXT NOT NULL, prefix TEXT NOT NULL
 )`)
  // Preserve existing libraries' relative links. New sites usually serve static files at /.
  store.db
    .prepare(
      `INSERT OR IGNORE INTO preferences VALUES(1,?,'hd',
 CASE WHEN EXISTS(SELECT 1 FROM photos) THEN 'gallery/' ELSE '/gallery/' END)`,
    )
    .run(defaultBlog)
  const get = () =>
    store.db
      .prepare('SELECT blog,profile,prefix FROM preferences WHERE id=1')
      .get() as unknown as Preferences
  function save(value: Preferences) {
    if (
      !value ||
      typeof value.blog !== 'string' ||
      typeof value.profile !== 'string' ||
      !Object.hasOwn(profiles, value.profile) ||
      !['gallery/', '/gallery/'].includes(value.prefix)
    )
      throw new Invalid('请检查发布设置')
    const raw = value.blog.trim()
    const path = raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw
    if (!isAbsolute(path) || path.includes('\0'))
      throw new Invalid('请输入绝对路径或以 ~/ 开头的路径')
    const blog = resolve(path)
    if (blog !== get().blog) checkBlog(blog)
    store.db
      .prepare('UPDATE preferences SET blog=?,profile=?,prefix=? WHERE id=1')
      .run(blog, value.profile, value.prefix)
    return get()
  }
  return { get, save }
}
