import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import handle from '../api/index.ts'

const server = createServer(handle)
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const request = (path, options) => fetch(origin + path, {
  ...options,
  signal: AbortSignal.timeout(5000),
})

try {
  const health = await request('/health')
  assert.equal(health.status, 200)
  assert.equal(await health.text(), 'OK')
  for (const path of ['/', '/scalar', '/ui']) {
    const page = await request(path)
    assert.equal(page.status, 200, path)
    assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  }
  assert.equal((await (await request('/doc')).json()).openapi, '3.0.0')
  const invalidLogin = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(invalidLogin.status, 400)
  assert.equal((await invalidLogin.json()).error, 'Invalid request body')
} finally {
  server.close()
  server.closeAllConnections()
}

console.log('Vercel handler served health, documentation and login requests.')
