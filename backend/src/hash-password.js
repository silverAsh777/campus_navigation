import bcrypt from 'bcryptjs'
import { stdin, stdout } from 'node:process'

if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
  console.error('Run this command in a terminal so the password can be entered without echo.')
  process.exit(1)
}

stdout.write('Admin password (12+ characters, hidden): ')
stdin.setRawMode(true)
stdin.resume()
let password = ''
stdin.on('data', async (buffer) => {
  const input = buffer.toString('utf8')
  if (input === '\u0003') process.exit(130)
  if (input === '\r' || input === '\n') {
    stdin.setRawMode(false)
    stdout.write('\n')
    stdin.pause()
    if (password.length < 12) {
      console.error('Use at least 12 characters.')
      process.exit(1)
    }
    console.log(`ADMIN_PASSWORD_HASH=${await bcrypt.hash(password, 12)}`)
    password = ''
    return
  }
  if (input === '\u007f' || input === '\b') password = password.slice(0, -1)
  else password += input
})
