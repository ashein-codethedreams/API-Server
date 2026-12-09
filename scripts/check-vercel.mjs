import assert from 'node:assert/strict'
import handle from '../api/index.ts'

const origin = 'https://deployment.example'
const health = await handle(new Request(origin + '/health'))
assert.equal(health.status, 200, 'Health endpoint failed')
assert.equal(await health.text(), 'OK')

const home = await handle(new Request(origin))
assert.equal(home.status, 200, 'Home page failed')
assert.match(home.headers.get('content-type') ?? '', /text\/html/)

console.log('Vercel handler served the home page and health endpoint.')
