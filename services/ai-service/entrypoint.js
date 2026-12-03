import path from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'))
await import('../../server/src/config/bootstrap.js')
await import('./server.js')
