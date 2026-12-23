import { makeApp } from './app.ts'
process.umask(0o077)
const port = Number(process.env.PORT || 8760)
const app = makeApp(undefined, port)
const address = await app.listen({ port, host: '127.0.0.1' })
console.log('MiniGallery · ' + address)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await app.close()
  })
