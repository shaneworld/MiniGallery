import { makeApp } from './app.ts'
process.umask(0o077)
const port = Number(process.env.PORT || 8760)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT 必须为 1 到 65535 的整数')
const app = makeApp(undefined, port)
const address = await app.listen({ port, host: '127.0.0.1' })
console.log('MiniGallery · ' + address)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await app.close()
  })
