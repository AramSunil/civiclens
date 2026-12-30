import express from 'express'
import { resolve } from 'node:path'
import { openStore } from './db.mjs'
import { createApi } from './api.mjs'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 5173)
const app = express()
app.disable('x-powered-by')
const db = await openStore(
  resolve(process.env.DATA_DIR || '.data'),
  process.env.SAMPLE_DATA !== '0',
)
delete db.credentials
app.use('/api', createApi(db))
if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({
    server: {
      middlewareMode: true,
      fs: {
        deny: [
          '**/.data/**',
          '**/.models/**',
          '**/*.sqlite*',
          '**/.env*',
          '**/*.{crt,pem}',
          '**/.git/**',
          '**/local-accounts.txt',
        ],
      },
    },
    appType: 'spa',
  })
  app.use(vite.middlewares)
} else {
  app.use(express.static('dist'))
  app.get('/{*path}', (_req, res) => res.sendFile(resolve('dist/index.html')))
}
app.listen(port, '127.0.0.1', () => console.log('CivicLens running at http://127.0.0.1:' + port))
