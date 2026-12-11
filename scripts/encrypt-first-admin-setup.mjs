import fs from 'node:fs/promises'
import { loadLocalEnvironment } from '../server/src/config/supabaseSetup.js'
import { encryptInitialAdminPassword } from '../server/src/database/firstAdminSetup.js'

await loadLocalEnvironment()
const path = 'data/first-administrator-setup.json'
const setup = JSON.parse(await fs.readFile(path, 'utf8'))
if (typeof setup.password !== 'string') {
  if (setup.passwordEncrypted) {
    console.log('The initial administrator password is already encrypted.')
    process.exit(0)
  }
  throw new Error('The bootstrap file does not contain a password to encrypt.')
}
setup.passwordEncrypted = encryptInitialAdminPassword(setup.password)
delete setup.password
await fs.writeFile(path, `${JSON.stringify(setup, null, 2)}\n`, { mode: 0o600 })
await fs.chmod(path, 0o600)
console.log('Encrypted the initial administrator password at rest.')
