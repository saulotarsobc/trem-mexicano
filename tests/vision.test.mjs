import { scoreTiles } from '../src/shared/vision.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Worker } from 'node:worker_threads'

function detect(frame) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../src/main/vision-worker.ts', import.meta.url), { workerData: frame })
    worker.once('message', resolve)
    worker.once('error', reject)
  })
}

const marks = [
  [-80, -60, [25, 25, 25]],
  [-55, -60, [235, 190, 15]],
  [65, 60, [30, 65, 190]],
  [90, 60, [220, 90, 20]],
]

function scene(visibleOnly, angle = 0, divider = false) {
  const width = 640, height = 400
  const data = new Uint8ClampedArray(width * height * 4)
  const cos = Math.cos(angle), sin = Math.sin(angle)
  for (let i = 0; i < width * height; i++) {
    const dx = i % width - width / 2, dy = Math.floor(i / width) - height / 2
    const x = dx * cos + dy * sin, y = dy * cos - dx * sin
    // Four touching 240 x 120 tiles with rounded corners and a thin seam.
    const u = Math.abs(x), v = Math.abs(y)
    data[i * 4 + 3] = 255
    if (Math.hypot(Math.max(0, Math.abs(u - 120) - 103.5), Math.max(0, Math.abs(v - 60) - 43.5)) > 16) continue
    const light = 230 - Math.round(125 * Math.exp(-((x - 140) ** 2 + (y + 60) ** 2) / 140))
    let color = [light, light, light]
    if (Math.hypot(x + 140, y - 60) <= 9) color = [145, 145, 145]
    if (divider && Math.abs(u - 120) <= 1) color = [55, 55, 55]
    for (const [mx, my, rgb] of marks) {
      if (Math.hypot(x - mx, y - my) <= 9) color = rgb
    }
    data.set(color, i * 4)
  }
  return { width, height, data, visibleOnly }
}

function blur({ data, width }) {
  for (const step of [4, width * 4]) {
    const source = data.slice()
    for (let i = step * 2; i < data.length - step * 2; i++) {
      data[i] = (source[i - step * 2] + 4 * source[i - step] + 6 * source[i] +
        4 * source[i + step] + source[i + step * 2]) / 16
    }
  }
}

for (const visibleOnly of [false, true]) {
  for (const [angle, blurred] of [[0, false], [0.23, false], [0.12, true], [0, true]]) {
    test(`counts only real pips (visibleOnly=${visibleOnly}, angle=${angle}, blurred=${blurred})`, async () => {
      const frame = scene(visibleOnly, angle)
      if (blurred) blur(frame)
      const { pips, tiles } = await detect(frame)
      assert.equal(tiles.length, visibleOnly ? 0 : 4, JSON.stringify(tiles))
      if (!visibleOnly) {
        const scores = scoreTiles({ tiles, pips })
        assert.deepEqual(scores.map(t => t.total).sort(), [0, 0, 2, 2])
        const blank = scores.find(t => !t.total)
        const edited = scoreTiles({ tiles, pips: [...pips, blank.center] })
        assert.deepEqual(edited.map(t => t.total).sort(), [0, 1, 2, 2])
      }
      assert.equal(pips.length, marks.length, JSON.stringify(pips))
      for (const [x, y] of marks) {
        const cx = 320 + x * Math.cos(angle) - y * Math.sin(angle)
        const cy = 200 + x * Math.sin(angle) + y * Math.cos(angle)
        assert.ok(pips.some(p => Math.hypot(p.x - cx, p.y - cy) < 2))
      }
    })
  }
}

test('ignores unbounded dots unless visible-only mode is requested', async () => {
  const data = new Uint8ClampedArray(200 * 200 * 4).fill(255)
  for (let i = 0; i < 40000; i++) {
    if (Math.hypot(i % 200 - 100, Math.floor(i / 200) - 100) < 9) data.fill(0, i * 4, i * 4 + 3)
  }
  const frame = { width: 200, height: 200, data }
  assert.deepEqual(await detect(frame), { tiles: [], pips: [] })
  assert.equal((await detect({ ...frame, visibleOnly: true })).pips.length, 1)
})

for (const background of [45, 255]) {
  test(`reads a foreshortened 12–1 and ignores the divider on background ${background}`, async () => {
    const width = 480, height = 320
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      const dx = i % width - 240
      const scale = 1 + dx / 800
      const x = dx / scale, y = (Math.floor(i / width) - 160) / scale
      let value = background
      if (Math.hypot(Math.max(0, Math.abs(x) - 118), Math.max(0, Math.abs(y) - 54)) <= 10) {
        value = 230
        if (Math.abs(x) < 1.5 || Math.hypot(x, y) < 7 || Math.hypot(x - 64, y) < 7) value = 20
        for (const mx of [-100, -64, -28]) {
          for (const my of [-42, -14, 14, 42]) {
            if (Math.hypot(x - mx, y - my) < 7) value = 20
          }
        }
      }
      data.fill(value, i * 4, i * 4 + 3)
      data[i * 4 + 3] = 255
    }
    const result = await detect({ width, height, data })
    const scores = scoreTiles(result)
    assert.equal(scores.length, 1, JSON.stringify(scores))
    assert.deepEqual([scores[0].left, scores[0].right, scores[0].total], [12, 1, 13])
    assert.equal(scores[0].uncertain, true) // Strong taper warrants review.
  })
}

test('separates touching tiles with full-width dividers', async () => {
  const result = await detect(scene(false, 0, true))
  for (const { center } of result.tiles) {
    assert.ok(Math.abs(Math.abs(center.x - 320) - 120) < 8)
    assert.ok(Math.abs(Math.abs(center.y - 200) - 60) < 8)
  }
  assert.deepEqual(scoreTiles(result).map(t => t.total).sort(), [0, 0, 2, 2])
})
