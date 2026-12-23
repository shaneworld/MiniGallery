import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { openStore } from '../server/store.ts'
import { exportBlog } from '../server/export.ts'

process.umask(0o077)
const store = openStore()
try {
  const { total, copied } = exportBlog(
    store,
    resolve(process.argv[2] || join(homedir(), 'Blog')),
  )
  console.log(
    '已发布 ' +
      total +
      ' 张，本次复制 ' +
      copied +
      ' 张。没有删除或提交任何文件。',
  )
} finally {
  store.db.close()
}
