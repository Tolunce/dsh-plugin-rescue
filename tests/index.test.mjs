import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../index.js'

function makeRequest(method, url, body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const request = Readable.from(chunks)
  request.method = method
  request.url = url
  request.headers = { host: '127.0.0.1:51209', ...headers }
  return request
}

function makeResponse() {
  return {
    headersSent: false,
    writableEnded: false,
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
      this.headersSent = true
    },
    end(body) {
      this.body = body
      this.writableEnded = true
    },
  }
}

async function invoke(handler, method, url, body, headers) {
  const response = makeResponse()
  await handler(makeRequest(method, url, body, headers), response)
  return { status: response.status, headers: response.headers, body: JSON.parse(response.body) }
}

test('apply wires a protected route and the plugin_rescue tool to the same service', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-plugin-rescue-index-'))
  const routes = []
  let tool
  const disposers = []
  const pluginManager = {
    listBundles: async () => [],
    listPlugins: async () => [],
    listVersions: async () => ({ status: 'listed', versions: [], installed: '1.0.0', registry: null, attempts: [], omitted: 0 }),
    registries: async () => ({ registry: 'https://registry.npmjs.org/', fallbackRegistries: [], resolved: null }),
  }
  const ctx = {
    pluginManager,
    get(name) {
      if (name === 'webServer') return { register(route) { routes.push(route); return () => {} } }
      if (name === 'tools') return { register(definition) { tool = definition; return () => {} } }
      return undefined
    },
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
  }
  try {
    apply(ctx, { downloadDir: dir })
    assert.equal(routes.length, 1)
    const route = routes[0]
    assert.equal(route.kind, 'prefix')
    assert.equal(route.path, '/plugin-rescue')
    assert.equal(route.auth, 'required')
    assert.equal(tool.name, 'plugin_rescue')
    assert.deepEqual(tool.parameters.properties.action.enum, ['scan', 'alternatives', 'download'])
    assert.equal(typeof tool.output.render, 'function')

    const state = await invoke(route.handler, 'GET', '/plugin-rescue/api/state')
    assert.equal(state.status, 200)
    assert.equal(state.body.ok, true)
    assert.equal(state.body.downloads.length, 0)
    assert.equal(state.headers['cache-control'], 'no-store')
    assert.equal(state.headers['x-content-type-options'], 'nosniff')

    const wrongMethod = await invoke(route.handler, 'POST', '/plugin-rescue/api/state', {})
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.allow, 'GET')

    const crossSite = await invoke(route.handler, 'POST', '/plugin-rescue/api/download', { packageName: 'x', version: '1.0.0' }, { 'sec-fetch-site': 'cross-site' })
    assert.equal(crossSite.status, 403)
    assert.equal(crossSite.body.error.code, 'origin-refused')

    const crossOrigin = await invoke(route.handler, 'POST', '/plugin-rescue/api/download', { packageName: 'x', version: '1.0.0' }, { origin: 'https://evil.example' })
    assert.equal(crossOrigin.status, 403)

    const unknown = await invoke(route.handler, 'GET', '/plugin-rescue/api/unknown')
    assert.equal(unknown.status, 404)

    const invalidJson = await invoke(route.handler, 'POST', '/plugin-rescue/api/download', '{not-json')
    assert.equal(invalidJson.status, 400)
    assert.equal(invalidJson.body.error.code, 'invalid-input')

    const invalidRequest = await invoke(route.handler, 'POST', '/plugin-rescue/api/download', { packageName: '../bad', version: '1.0.0' }, { origin: 'http://127.0.0.1:51209', 'sec-fetch-site': 'same-origin' })
    assert.equal(invalidRequest.status, 400)
    assert.equal(invalidRequest.body.error.code, 'invalid-package')

    const invalidAction = await tool.execute({ action: 'nonsense' }, { signal: new AbortController().signal })
    assert.equal(invalidAction.ok, false)
    assert.equal(invalidAction.error.code, 'invalid-input')

    const invalidToolDownload = await tool.execute({ action: 'download', packageName: '../bad', version: '1.0.0' }, { signal: new AbortController().signal })
    assert.equal(invalidToolDownload.ok, false)
    assert.equal(invalidToolDownload.error.code, 'invalid-input')

    for (const disposer of disposers.reverse()) disposer()
  } finally {
    for (const disposer of disposers.reverse()) {
      try { disposer() } catch {}
    }
    await rm(dir, { recursive: true, force: true })
  }
})
