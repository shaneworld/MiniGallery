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
export interface Library {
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
  state: 'new' | 'same' | 'conflict' | 'remote'
  bytes?: number
  id?: string
}
export type SyncPlan = { base: string; items: SyncItem[] }
export type SyncChange = { op: 'put' | 'withdraw'; key: string; hash: string }
