import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { request } from 'node:http'
import path from 'node:path'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import jpeg from 'jpeg-js'
import { startPhoneServer } from '../src/main/phone-server.ts'

const sample = await readFile(new URL('./fixtures/48-pontos.jpg', import.meta.url))

async function analyze(photo) {
  const worker = new Worker(new URL('../src/main/vision-worker.ts', import.meta.url), { workerData: photo })
  try {
    const [result] = await once(worker, 'message')
    return result
  } finally {
    await worker.terminate()
  }
}

async function connect(t, { detect = analyze, game } = {}) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  t.after(stop)
  const results = []
  const url = await startPhoneServer('127.0.0.1', path.resolve('out/phone'), controller.signal,
    detect, result => results.push(result), game)
  const { origin, hash } = new URL(url)
  assert.ok(hash.length > 1)
  const authorization = 'Bearer ' + hash.slice(1)
  const upload = (body, headers = {}, query = '') => fetch(origin + '/api/detect' + query, {
    method: 'POST', body, headers: { authorization, 'content-type': 'image/jpeg', ...headers },
  })
  return { origin, authorization, upload, results, stop }
}

test('serves the mobile build without sharing the session key or desktop files', async t => {
  const { origin, authorization, stop } = await connect(t)
  const response = await fetch(origin)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.ok(!html.includes(authorization.slice(7)))
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)[1]
  const bundle = await fetch(origin + script)
  assert.equal(bundle.status, 200)
  assert.match(bundle.headers.get('content-type'), /javascript/)
  await bundle.arrayBuffer()
  assert.equal((await fetch(origin + '/main/index.js')).status, 404)
  assert.equal((await fetch(origin + '/api/game', { headers: { authorization } })).status, 404)
  stop()
  await assert.rejects(fetch(origin))
  const next = await connect(t)
  assert.equal((await next.upload(sample, { authorization })).status, 401)
})

test('analyzes a phone JPEG in the vision worker and reports the same score to both screens', async t => {
  const { upload, results, origin } = await connect(t)
  const response = await upload(sample, { origin })
  assert.equal(response.status, 200)
  const { total, tiles, pips } = await response.json()
  assert.equal(total, 48)
  assert.deepEqual(tiles.map(tile => tile.total).sort(), [14, 16, 18])
  assert.deepEqual(results[0].detection.pips, pips)
  assert.equal(results[0].frame.data.length, 920 * 500 * 4)

  const visible = await (await upload(sample, {}, '?visibleOnly=1')).json()
  assert.equal(visible.total, 48)
  assert.deepEqual(visible.tiles, [])
  assert.equal(results[1].frame.visibleOnly, true)
})

test('rejects invalid upload requests before running a worker', async t => {
  const detect = t.mock.fn()
  const { origin, upload, authorization } = await connect(t, { detect })
  assert.equal((await upload(sample, { authorization: '' })).status, 401)
  assert.equal((await upload(sample, { authorization: 'Bearer invalid' })).status, 401)
  assert.equal((await upload(sample, { origin: 'http://example.test' })).status, 403)
  assert.equal((await upload(sample, { 'content-type': 'image/png' })).status, 415)
  assert.equal((await upload(null)).status, 411)
  // Only send the headers. The server must reject this before reading the body.
  const req = request(origin + '/api/detect', {
    method: 'POST', headers: { authorization, 'content-type': 'image/jpeg', 'content-length': 3 * 1024 * 1024 + 1 },
  })
  t.after(() => req.destroy())
  req.setTimeout(5000, () => req.destroy(new Error('Upload limit did not respond')))
  req.flushHeaders()
  const [response] = await once(req, 'response')
  assert.equal(response.statusCode, 413)
  response.resume()
  assert.equal(detect.mock.callCount(), 0)
})

test('rejects broken and oversized JPEGs without publishing a score', async t => {
  const { upload, results } = await connect(t)
  const oversized = jpeg.encode({ width: 1281, height: 32, data: Buffer.alloc(1281 * 32 * 4) }).data
  assert.equal((await upload('not a JPEG')).status, 422)
  assert.equal((await upload(oversized)).status, 422)
  assert.deepEqual(results, [])
})

test('limits concurrent analyses and releases the slot after a failure', { timeout: 10000 }, async t => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const detect = t.mock.fn(() => null)
  detect.mock.mockImplementationOnce(() => {
    started.resolve()
    return pending.promise
  })
  const { upload } = await connect(t, { detect })
  const first = upload(sample)
  await started.promise
  assert.equal((await upload(sample)).status, 429)
  pending.reject(new Error('Worker stopped'))
  assert.equal((await first).status, 500)
  assert.equal((await upload(sample)).status, 422)
  assert.equal(detect.mock.callCount(), 2)
})

test('closing a session discards a photo still being analyzed', { timeout: 10000 }, async t => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const { upload, stop, results } = await connect(t, { detect: () => {
    started.resolve()
    return pending.promise
  } })
  const interrupted = assert.rejects(upload(sample))
  await started.promise
  stop()
  pending.resolve({ detection: { pips: [], tiles: [] } })
  await interrupted
  assert.deepEqual(results, [])
})

test('authenticates remote reads and commands, and reports stale revisions', async t => {
  const state = { game: { players: [], rounds: [], draft: {} }, showChart: false, revision: 'v1' }
  const game = t.mock.fn(async request => {
    if (!request) return { state }
    if (request.revision !== state.revision) return { state, error: 'Rodada alterada' }
    state.showChart = request.command.show
    state.revision = 'v2'
    return { state }
  })
  const { origin, authorization } = await connect(t, { game })
  const url = origin + '/api/game'
  const command = { revision: 'v1', command: { type: 'chart', show: true } }
  const post = (body, key = authorization) => fetch(url, {
    method: 'POST', body, headers: { authorization: key, 'content-type': 'application/json' },
  })
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await post(JSON.stringify(command), 'Bearer invalid')).status, 401)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post(JSON.stringify({ command: command.command }))).status, 400)
  assert.equal((await post(JSON.stringify({ revision: 'v1', command: {} }))).status, 400)
  assert.equal((await post(JSON.stringify({ ...command, padding: 'a'.repeat(4096) }))).status, 400)
  assert.equal((await fetch(url, { method: 'POST', body: '{}', headers: { authorization } })).status, 415)
  assert.equal(game.mock.callCount(), 0)
  const initial = await fetch(url, { headers: { authorization } })
  assert.equal(initial.status, 200)
  assert.deepEqual(await initial.json(), { state })
  assert.deepEqual(game.mock.calls[0].arguments, [null])
  const updated = await post(JSON.stringify(command))
  assert.equal(updated.status, 200)
  assert.deepEqual(game.mock.calls[1].arguments, [command])
  assert.equal((await updated.json()).state.showChart, true)
  const stale = await post(JSON.stringify(command))
  assert.equal(stale.status, 409)
  assert.deepEqual(await stale.json(), { state, error: 'Rodada alterada' })
  game.mock.mockImplementationOnce(async () => { throw new Error('Desktop unavailable') })
  assert.equal((await fetch(url, { headers: { authorization } })).status, 503)
})
