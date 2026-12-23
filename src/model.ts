export interface Photo {
  id: string
  name: string
  title: string
  tags: string
  album: string | null
  width: number
  height: number
  format: string
  bytes: number
  profile: Profile | 'legacy'
  webWidth: number | null
  webHeight: number | null
  webBytes: number
  thumbBytes: number
  created: number
  favorite: number
  published: string | null
  deleted: number | null
}
export interface Album {
  id: string
  name: string
}
export interface Preferences {
  blog: string
  profile: Profile
  prefix: 'gallery/' | '/gallery/'
}
export interface Library {
  preferences?: Preferences
  remote?: string
  photos: Photo[]
  albums: Album[]
  root: string
  free: number
}
export type Action =
  'publish' | 'withdraw' | 'favorite' | 'trash' | 'restore' | 'purge' | 'album'
export function markdown(
  photo: Pick<Photo, 'title' | 'published'>,
  base = 'gallery/',
) {
  if (!photo.published) throw new Error('请先发布')
  return (
    '![' +
    photo.title.replace(/[\\[\]]/g, '\\$&').replace(/[\r\n]/g, ' ') +
    '](' +
    base +
    photo.published +
    ')'
  )
}

export interface SyncItem {
  key: string
  title: string
  hash: string
  previous?: string
  state: 'update' | 'new' | 'same' | 'conflict' | 'remote'
  bytes?: number
  id?: string
}
export type SyncPlan = { target?: string; base: string; items: SyncItem[] }
export type SyncChange = {
  target?: string
  op: 'put' | 'withdraw' | 'replace'
  previous?: string
  key: string
  hash: string
}

export const profiles = {
  standard: {
    name: '标准',
    edge: 2560,
    note: '长边至多 2560 px，质量 90，适合日常照片。',
  },
  hd: {
    name: '高清',
    edge: 3840,
    note: '长边至多 3840 px，PNG 使用无损编码，其他图片质量 95。',
  },
  lossless: {
    name: '无损',
    edge: 0,
    note: '保留全部尺寸，WebP 无损编码，推荐文字截图。',
  },
  original: {
    name: '原尺寸',
    edge: 0,
    note: '保留全部尺寸，以质量 95 编码，适合大幅照片。',
  },
} as const
export type Profile = keyof typeof profiles

export interface Connection {
  host: string
  port: number
  base: string
}
