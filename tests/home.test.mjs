import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { HomePage } from '../src/ui/Home.ts'

// Run the page's event handlers with a controllable network and a minimal DOM.
function mountPage(fetch) {
  function element() {
    return {
      children: [],
      classList: { toggle() {} },
      addEventListener(event, handler) { this[event] = handler },
      append(...items) { this.children.push(...items) },
      replaceChildren() { this.children = [] },
      querySelector() { return element() },
      querySelectorAll() { return [] },
      setAttribute() {},
      reset() {},
    }
  }

  const elements = new Map()
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, element())
    return elements.get(id)
  }

  const [, script] = String(HomePage()).match(/<script>([\s\S]*?)<\/script>/)
  runInNewContext(script, { document: { getElementById, createElement: element }, fetch })
  return getElementById
}

test('signing out discards an in-flight todo list', async () => {
  const pendingList = Promise.withResolvers()
  const requestedList = Promise.withResolvers()
  const get = mountPage(async url => {
    if (url === '/health') return new Response('OK')
    if (url === '/auth/login') return Response.json({ accessToken: 'first', user: { email: 'first@example.test' } })
    assert.equal(url, '/todos?page=1')
    requestedList.resolve()
    return pendingList.promise
  })

  const login = get('auth-form').submit({ preventDefault() {}, submitter: { value: 'login' } })
  await requestedList.promise
  get('logout').click()
  pendingList.resolve(Response.json({ data: [{ id: 1, title: 'Private' }], pagination: { page: 1, totalPages: 1 } }))
  await login

  assert.equal(get('todo-list').children[0].textContent, 'Sign in to load your todos.')
  assert.equal(get('account').hidden, true)
})

test('a failed health response marks the service unavailable', async () => {
  const get = mountPage(async () => new Response('Unavailable', { status: 503 }))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(get('service-status').textContent, 'Service unavailable')
  assert.equal(get('health-value').textContent, 'OFFLINE')
})
