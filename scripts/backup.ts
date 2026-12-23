import { backup } from 'node:sqlite'
import { join } from 'node:path'
import { openStore } from '../server/store.ts'
process.umask(0o077)
const store = openStore()
const file = join(
  store.root,
  'backups',
  new Date().toISOString().replaceAll(':', '-') + '.sqlite',
)
try {
  await backup(store.db, file)
  console.log('数据库快照（不含原图）', file)
} finally {
  store.db.close()
}
