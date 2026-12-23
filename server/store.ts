import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, extname, join, resolve, dirname } from 'node:path'
import {
  mkdirSync,
  readdirSync,
  chmodSync,
  existsSync,
  writeFileSync,
  rmSync,
  statfsSync,
  copyFileSync,
  mkdtempSync,
  linkSync,
  lstatSync,
  renameSync,
  readFileSync,
} from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { profiles, type Profile } from '../src/model.ts'
import type { Photo, Library, Album, Action } from '../src/model.ts'

export const defaultRoot = resolve(
  process.env.MINIGALLERY_ROOT || join(homedir(), 'Gallery'),
)
export const maxSize = 40 * 1024 * 1024
const pixelLimit = 60_000_000
const formats = new Map([
  ['jpeg', 'jpg'],
  ['png', 'png'],
  ['webp', 'webp'],
  ['heif', 'avif'],
])
const columns =
  'id,name,title,tags,album,width,height,format,bytes,profile,webWidth,webHeight,webBytes,thumbBytes,created,favorite,published,deleted'
export class Invalid extends Error {}
function text(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit)
    throw new Invalid('字段格式或长度不正确')
  return value.trim()
}
function clean(files: string[]) {
  for (const f of files) rmSync(f, { force: true })
}
export function digest(data: Buffer) {
  return createHash('sha256').update(data).digest('hex')
}
function sanitizeSvg(input: Buffer): Promise<Buffer> {
  if (input.length > 4 * 1024 * 1024) throw new Invalid('SVG 不能超过 4 MiB')
  return new Promise((resolve, reject) => {
    const child = execFile(
      'python3',
      [
        '-I',
        join(import.meta.dirname, '../deploy/receiver.py'),
        '--sanitize-svg',
      ],
      { encoding: 'buffer', timeout: 12000, maxBuffer: 4 * 1024 * 1024 },
      (err, out) => {
        if (err)
          reject(
            new Invalid(
              err.code === 'ENOENT'
                ? '处理 SVG 需要 Python 3'
                : 'SVG 无效或含不支持的元素、脚本或外部资源',
            ),
          )
        else resolve(out)
      },
    )
    child.stdin?.on('error', () => reject(new Invalid('无法读取 SVG')))
    child.stdin?.end(input)
  })
}
async function encode(
  image: ReturnType<typeof sharp>,
  format: string,
  profile: Profile,
  svg?: Buffer,
) {
  if (svg) {
    const { width, height } = await image.metadata()
    return { data: svg, info: { width, height, size: svg.length } }
  }
  const edge = profiles[profile].edge
  const render = image.clone().autoOrient()
  if (edge)
    render.resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
  const lossless =
    profile === 'lossless' || (profile === 'hd' && format === 'png')
  return render
    .webp({ lossless, quality: profile === 'standard' ? 90 : 95, effort: 4 })
    .toBuffer({ resolveWithObject: true })
    .catch(() => {
      throw new Invalid('无法生成 WebP，请检查原图或选择较小的尺寸')
    })
}
export function openStore(root = defaultRoot) {
  if (root === homedir() || root === '/')
    throw new Error('请选择独立的数据目录')
  if (
    existsSync(root) &&
    (!lstatSync(root).isDirectory() ||
      (!existsSync(join(root, 'database/gallery.sqlite')) &&
        readdirSync(root).some((f) => f !== '.DS_Store')))
  )
    throw new Error(
      '数据目录须为空目录或已有的 MiniGallery 图库，请指定 MINIGALLERY_ROOT',
    )
  for (const dir of [
    'database',
    'originals',
    'derivatives',
    'thumbnails',
    'published',
    'backups',
    'temp',
  ]) {
    mkdirSync(join(root, dir), { recursive: true, mode: 0o700 })
  }
  chmodSync(root, 0o700)
  const db = new DatabaseSync(join(root, 'database/gallery.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS albums(id TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS photos(
      id TEXT PRIMARY KEY,hash TEXT UNIQUE NOT NULL,name TEXT NOT NULL,title TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',album TEXT REFERENCES albums(id) ON DELETE SET NULL,
      width INTEGER,height INTEGER,format TEXT,bytes INTEGER,webBytes INTEGER,thumbBytes INTEGER,
      created INTEGER,favorite INTEGER NOT NULL DEFAULT 0,published TEXT,deleted INTEGER
    );
    CREATE INDEX IF NOT EXISTS timeline ON photos(created DESC);
  `)
  db.exec(`CREATE TABLE IF NOT EXISTS versions(
    id TEXT REFERENCES photos(id) ON DELETE CASCADE,
    hash TEXT NOT NULL, PRIMARY KEY(id,hash)
  )`)
  const fields = db.prepare('PRAGMA table_info(photos)').all()
  if (!fields.some((c) => c.name === 'profile')) {
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE photos ADD COLUMN profile TEXT NOT NULL DEFAULT 'legacy';
      ALTER TABLE photos ADD COLUMN webWidth INTEGER;
      ALTER TABLE photos ADD COLUMN webHeight INTEGER;
      COMMIT;`)
  }
  function knownVersion(id: string, hash: string) {
    return !!db
      .prepare('SELECT 1 FROM versions WHERE id=? AND hash=?')
      .get(id, hash)
  }
  function get(id: string): Photo {
    const photo = db
      .prepare('SELECT ' + columns + ' FROM photos WHERE id=?')
      .get(id)
    if (!photo) throw new Invalid('找不到图片，请刷新')
    return photo as unknown as Photo
  }
  function paths(p: Pick<Photo, 'id' | 'format'>) {
    return {
      original: join(root, 'originals', p.id + '.' + p.format),
      web: join(
        root,
        'derivatives',
        p.id + (p.format === 'svg' ? '.svg' : '.webp'),
      ),
      thumb: join(root, 'thumbnails', p.id + '.webp'),
    }
  }
  function library(): Library {
    const { bavail, bsize } = statfsSync(root)
    return {
      root,
      free: bavail * bsize,
      photos: db
        .prepare(
          'SELECT ' + columns + ' FROM photos ORDER BY created DESC,rowid DESC',
        )
        .all() as unknown as Photo[],
      albums: db
        .prepare('SELECT * FROM albums ORDER BY rowid')
        .all() as unknown as Album[],
    }
  }
  function albumId(value: unknown) {
    if (value === null || value === '') return null
    const id = text(value, 40)
    if (!db.prepare('SELECT id FROM albums WHERE id=?').get(id))
      throw new Invalid('相册不存在')
    return id
  }
  function album(name: unknown, id?: string) {
    const title = text(name, 48)
    if (!title) throw new Invalid('请输入相册名称')
    if (
      db
        .prepare('SELECT id FROM albums WHERE name=? AND id<>?')
        .get(title, id || '')
    )
      throw new Invalid('相册名称已存在')
    if (id)
      db.prepare('UPDATE albums SET name=? WHERE id=?').run(title, albumId(id))
    else db.prepare('INSERT INTO albums VALUES (?,?)').run(randomUUID(), title)
  }
  function removeAlbum(id: string) {
    db.prepare('DELETE FROM albums WHERE id=?').run(albumId(id))
  }
  function edit(id: string, data: Partial<Photo>) {
    const title = text(data.title, 160)
    if (!title) throw new Invalid('请输入图片名称')
    const tags = [
      ...new Set(
        text(data.tags, 500)
          .split(/[,，\n]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ].join(', ')
    db.prepare('UPDATE photos SET title=?,tags=?,album=? WHERE id=?').run(
      title,
      tags,
      albumId(data.album),
      get(id).id,
    )
  }
  function duplicate(hash: string) {
    const existing = db
      .prepare('SELECT id,deleted FROM photos WHERE hash=?')
      .get(hash)
    if (existing?.deleted) throw new Invalid('相同图片已在回收站，可恢复')
    return existing
      ? { photo: get(String(existing.id)), duplicate: true }
      : undefined
  }
  async function decode(raw: Buffer) {
    const heic = /^ftyp(heic|heix|hevc|hevx|mif1)/.test(
      raw.toString('ascii', 4, 12),
    )
    let input = raw
    if (heic) {
      if (process.platform !== 'darwin')
        throw new Invalid('HEIC 转换需要 macOS')
      const tmp = join(root, 'temp', randomUUID())
      try {
        writeFileSync(tmp + '.heic', raw)
        await promisify(execFile)(
          '/usr/bin/sips',
          ['-s', 'format', 'png', tmp + '.heic', '--out', tmp + '.png'],
          { timeout: 30000 },
        )
        input = readFileSync(tmp + '.png')
      } catch {
        throw new Invalid('HEIC 无法解码，请导出 JPEG 后重试')
      } finally {
        clean([tmp + '.heic', tmp + '.png'])
      }
    }
    const svg =
      !heic && /^\s*</.test(raw.subarray(0, 4096).toString('utf8'))
        ? await sanitizeSvg(raw)
        : undefined
    if (svg) input = svg
    const magic = input.toString('ascii', 0, 12)
    if (!(
      svg ||
      (input.readUInt8(0) === 255 && input[1] === 216) ||
      (input[0] === 137 && magic.slice(1, 4) === 'PNG') ||
      magic.slice(8) === 'WEBP' ||
      magic.slice(4) === 'ftypavif'
    ))
      throw new Invalid('仅支持 JPEG、PNG、WebP、AVIF、SVG 和 HEIC 静态图片')
    const image = sharp(input, {
      limitInputPixels: pixelLimit,
      failOn: 'error',
    })
    const meta = await image.metadata().catch(() => {
      throw new Invalid('图片无法解码或超过 6000 万像素')
    })
    const format = svg ? 'svg' : heic ? 'heic' : formats.get(meta.format)
    if (!format || (meta.pages || 1) > 1)
      throw new Invalid('不支持该格式或动图')
    return { image, format, meta, svg }
  }
  async function ingest(
    raw: Buffer,
    filename: string,
    target: string | null = null,
  ) {
    if (raw.length > maxSize || !raw.length)
      throw new Invalid('仅支持 40 MB 以内的图片')
    const hash = createHash('sha256').update(raw).digest('hex')
    const found = duplicate(hash)
    if (found) return found
    const id = randomUUID()
    const name =
      basename(filename)
        .replace(/[\u0000-\u001f]/g, '')
        .slice(0, 200) || 'image'
    const title =
      name.slice(0, name.length - extname(name).length).slice(0, 160) ||
      '未命名'
    const { image, format, meta, svg } = await decode(raw)
    const size = meta.autoOrient
    const [web, thumb] = await Promise.all([
      encode(image, format, 'hd', svg),
      image
        .clone()
        .autoOrient()
        .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer(),
    ]).catch(() => {
      throw new Invalid('转换失败，请检查图片是否损坏')
    })
    const again = duplicate(hash)
    if (again) return again
    const files = paths({ id, format })
    try {
      writeFileSync(files.original, raw)
      writeFileSync(files.web, web.data)
      writeFileSync(files.thumb, thumb)
      db.prepare(
        'INSERT INTO photos(id,hash,name,title,album,width,height,format,bytes,webBytes,thumbBytes,created,profile,webWidth,webHeight) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      ).run(
        id,
        hash,
        name,
        title,
        albumId(target),
        size.width,
        size.height,
        format,
        raw.length,
        web.data.length,
        thumb.length,
        Date.now(),
        'hd',
        web.info.width,
        web.info.height,
      )
    } catch (err) {
      clean(Object.values(files))
      throw err
    }
    return { photo: get(id), duplicate: false }
  }
  async function publish(ids: string[], value: unknown = 'hd') {
    if (typeof value !== 'string' || !Object.hasOwn(profiles, value))
      throw new Invalid('请选择发布画质')
    const profile = value as Profile
    const photos = select(ids)
    if (photos.some((p) => p.deleted)) throw new Invalid('请先恢复图片')
    const stage = mkdtempSync(join(root, 'temp', 'publish-'))
    const jobs = []
    const changed: { target: string; backup?: string }[] = []
    try {
      // Encode sequentially and stage on disk before touching any live copy.
      for (const p of photos) {
        const raw = readFileSync(paths(p).original)
        const record = db
          .prepare('SELECT hash FROM photos WHERE id=?')
          .get(p.id)
        if (!record || digest(raw) !== record.hash)
          throw new Invalid('原图已变化，已停止发布')
        const { image, format, meta, svg } = await decode(raw)
        if (
          !svg &&
          !profiles[profile].edge &&
          Math.max(meta.width, meta.height) > 16383
        )
          throw new Invalid('WebP 单边上限为 16383 px，请选择高清或标准')
        const { data, info } = await encode(image, format, profile, svg)
        const d = new Date(p.created)
        const key =
          p.published ||
          [
            d.getFullYear(),
            String(d.getMonth() + 1).padStart(2, '0'),
            p.id + (svg ? '.svg' : '.webp'),
          ].join('/')
        const file = join(stage, p.id)
        writeFileSync(file, data)
        jobs.push({ p, key, file, info, hash: digest(data) })
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const { p, key, file, info, hash } of jobs) {
          const current = get(p.id)
          if (
            current.deleted ||
            current.published !== p.published ||
            current.profile !== p.profile ||
            current.webBytes !== p.webBytes
          )
            throw new Invalid('图片状态已变化，请刷新')
          const web = paths(p).web
          const dest = join(root, 'published', key)
          mkdirSync(dirname(dest), { recursive: true })
          if (existsSync(dest)) {
            if (
              !p.published ||
              !lstatSync(dest).isFile() ||
              !lstatSync(web).isFile()
            )
              throw new Invalid('发布路径冲突')
            const prev = readFileSync(dest)
            if (prev.length !== p.webBytes || !prev.equals(readFileSync(web)))
              throw new Invalid('发布副本不一致，请核对后再发布')
            db.prepare(
              'INSERT OR IGNORE INTO versions(id,hash) VALUES (?,?)',
            ).run(p.id, digest(prev))
          }
          db.prepare(
            'INSERT OR IGNORE INTO versions(id,hash) VALUES (?,?)',
          ).run(p.id, hash)
          const second = file + '.published'
          copyFileSync(file, second)
          for (const [source, target] of [
            [file, web],
            [second, dest],
          ]) {
            const backup = existsSync(target) ? source + '.backup' : undefined
            if (backup) linkSync(target, backup)
            renameSync(source, target)
            changed.push({ target, backup })
          }
          db.prepare(
            'UPDATE photos SET published=?,profile=?,webWidth=?,webHeight=?,webBytes=? WHERE id=?',
          ).run(key, profile, info.width, info.height, info.size, p.id)
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        for (const { target, backup } of changed.reverse()) {
          if (backup) renameSync(backup, target)
          else rmSync(target, { force: true })
        }
        throw e
      }
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  }
  function select(ids: string[]) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 5000 ||
      ids.some((id) => typeof id !== 'string')
    )
      throw new Invalid('请选择图片')
    return [...new Set(ids)].map(get)
  }
  function apply(ids: string[], action: Action, value?: unknown) {
    const selected = select(ids)
    const recycle = action === 'purge' || action === 'restore'
    for (const p of selected) {
      if (Boolean(p.deleted) !== recycle)
        throw new Invalid('图片状态已变化，请刷新')
      if (action === 'trash' && p.published)
        throw new Invalid('请先撤回已发布的图片')
    }

    const remove: string[] = []
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const p of selected) {
        switch (action) {
          case 'withdraw':
            if (p.published) remove.push(join(root, 'published', p.published))
            db.prepare('UPDATE photos SET published=NULL WHERE id=?').run(p.id)
            break
          case 'album':
            db.prepare('UPDATE photos SET album=? WHERE id=?').run(
              albumId(value),
              p.id,
            )
            break
          case 'favorite':
            db.prepare('UPDATE photos SET favorite=? WHERE id=?').run(
              value ? 1 : 0,
              p.id,
            )
            break
          case 'trash':
          case 'restore':
            db.prepare('UPDATE photos SET deleted=? WHERE id=?').run(
              recycle ? null : Date.now(),
              p.id,
            )
            break
          case 'purge':
            db.prepare('DELETE FROM photos WHERE id=?').run(p.id)
            remove.push(...Object.values(paths(p)))
            break
          default:
            throw new Invalid('未知操作')
        }
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')

      throw err
    }
    clean(remove)
  }
  return {
    db,
    root,
    library,
    paths,
    get,
    album,
    removeAlbum,
    edit,
    ingest,
    publish,
    knownVersion,
    apply,
  }
}
