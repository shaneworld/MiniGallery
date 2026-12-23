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
  photos: Photo[]
  albums: Album[]
  root: string
  free: number
}
export type Action =
  'publish' | 'withdraw' | 'favorite' | 'trash' | 'restore' | 'purge' | 'album'
export function markdown(photo: Photo) {
  if (!photo.published) throw new Error('请先发布')
  return (
    '![' +
    photo.title.replace(/[\\[\]]/g, '\\$&').replace(/[\r\n]/g, ' ') +
    '](gallery/' +
    photo.published +
    ')'
  )
}
