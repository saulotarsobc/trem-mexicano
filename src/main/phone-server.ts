import { randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join } from 'node:path'
import type { Photo, PhotoResult, PhoneNetwork, GameRequest, GameReply } from '../shared/phone.ts'
import { scoreTiles } from '../shared/vision.ts'

const maxBytes = 3 * 1024 * 1024
const mime: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp',
}

export function phoneNetworks(): PhoneNetwork[] {
  const networks = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    (entries ?? []).filter(({ address, family, internal }) =>
      !internal && family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
    ).map(({ address }) => ({ name, address })))
  // Prefer physical adapters over VPNs and virtual switches.
  const rank = ({ name }: PhoneNetwork) => /wi-?fi|wireless|wlan/i.test(name) ? 0 : /bridge/i.test(name) ? 1
    : /virtual|vethernet|vpn|docker|vmware|wsl/i.test(name) ? 2 : 1
  return [...networks.sort((a, b) => rank(a) - rank(b)), { name: 'Somente este PC', address: '127.0.0.1' }]
}

export async function startPhoneServer(
  host: string, root: string, signal: AbortSignal,
  analyze: (photo: Photo) => Promise<PhotoResult | null>,
  onResult: (result: PhotoResult) => void,
  game?: (request: GameRequest) => Promise<GameReply>,
) {
  // Only expose the mobile build. Never resolve a request path against the filesystem.
  const pages = new Map<string, { type: string, body: Buffer }>()
  pages.set('/', { type: 'text/html; charset=utf-8', body: await readFile(join(root, 'index.html')) })
  for (const file of await readdir(join(root, 'assets'))) {
    const type = mime[extname(file)]
    if (type) pages.set('/assets/' + file, { type, body: await readFile(join(root, 'assets', file)) })
  }
  signal.throwIfAborted()
  const token = randomBytes(24).toString('base64url')
  let origin = ''
  let busy = false
  const server = createServer({ requestTimeout: 20000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    function reply(status: number, value: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' })
      res.end(JSON.stringify(value))
    }
    if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin)) {
      return reply(403, { error: 'Origem inválida.' })
    }
    const page = pages.get(req.url ?? '')
    if (page && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': page.type })
      res.end(page.body)
      return
    }
    const visibleOnly = req.url === '/api/detect?visibleOnly=1'
    const gameRoute = req.url === '/api/game' && (req.method === 'GET' || req.method === 'POST') && game
    if (!gameRoute && (req.method !== 'POST' || (!visibleOnly && req.url !== '/api/detect'))) {
      return reply(404, { error: 'Caminho inválido.' })
    }
    if (req.headers.authorization !== 'Bearer ' + token) return reply(401, { error: 'Leia o QR Code novamente.' })
    if (gameRoute) {
      let request: GameRequest = null
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/json') return reply(415, { error: 'Envie JSON.' })
        const length = Number(req.headers['content-length'])
        if (!length || length > 4096) return reply(400, { error: 'Tamanho de comando inválido.' })
        try {
          const buffers: Buffer[] = []
          for await (const chunk of req) buffers.push(chunk)
          request = JSON.parse(Buffer.concat(buffers).toString('utf8'))
          if (!request || typeof request.revision !== 'string' || typeof request.command?.type !== 'string') {
            return reply(400, { error: 'Comando inválido.' })
          }
        } catch {
          return reply(400, { error: 'Comando inválido.' })
        }
      }
      if (signal.aborted) return
      try {
        const result = await gameRoute(request)
        return reply(result.error ? 409 : 200, result)
      } catch {
        return reply(503, { error: 'Placar indisponível. Verifique a conexão.' })
      }
    }
    if (req.headers['content-type'] !== 'image/jpeg') return reply(415, { error: 'Envie uma foto JPEG.' })
    const length = Number(req.headers['content-length'])
    if (!length) return reply(411, { error: 'Informe o tamanho da foto.' })
    if (length > maxBytes) return reply(413, { error: 'A foto excede 3 MB.' })
    if (busy) return reply(429, { error: 'Outra foto está em análise. Tente novamente.' })
    busy = true
    try {
      const buffers: Buffer[] = []
      for await (const chunk of req) buffers.push(chunk)
      if (signal.aborted) return
      const result = await analyze({ jpeg: Buffer.concat(buffers), visibleOnly })
      if (signal.aborted || res.destroyed) return
      if (!result) return reply(422, { error: 'JPEG inválido ou maior que 1280 pixels.' })
      const { detection } = result
      onResult(result)
      reply(200, { total: detection.pips.length, pips: detection.pips, tiles: scoreTiles(detection) })
    } catch {
      if (!res.destroyed) reply(500, { error: 'Não foi possível analisar a foto. Tente novamente.' })
    } finally {
      busy = false
    }
  })
  server.maxConnections = 16
  server.setTimeout(25000, socket => socket.destroy())
  signal.addEventListener('abort', () => {
    server.close()
    server.closeAllConnections()
  }, { once: true })
  await new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    server.once('error', reject)
    server.listen(0, host, resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Servidor indisponível')
  origin = 'http://' + host + ':' + address.port
  return origin + '/#' + token
}
