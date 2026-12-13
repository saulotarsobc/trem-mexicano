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

test('reads twelve glossy gray pips opposite three red ones, including after rotation', async () => {
  const width = 560, height = 440
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const x = i % width - width / 2, y = Math.floor(i / width) - height / 2
    const face = Math.hypot(Math.max(0, Math.abs(x) - 198), Math.max(0, Math.abs(y) - 82)) <= 32
    let color = face ? [212, 210, 207] : [42, 46, 55]
    if (Math.abs(x) < 10 && Math.abs(y) < 92) color = [32, 38, 58]
    for (const cx of [-187, -140, -93, -46]) {
      for (const cy of [-72, 0, 72]) {
        const radius = Math.hypot(x - cx, y - cy)
        if (radius > 19) continue
        const gray = Math.hypot(x - cx + 4, y - cy - 5) < 2 ? 215 : 155 - 43 * (radius / 19) ** 3
        color = [gray, gray + 1, gray + 6]
      }
    }
    for (const delta of [-58, 0, 58]) {
      if (Math.hypot(x - 114 - delta, y - delta) < 25) color = [144, 48, 55]
    }
    data.set([...color, 255], 4 * i)
  }
  blur({ width, data })
  const rotated = new Uint8ClampedArray(data.length)
  for (let i = 0; i < width * height; i++) {
    const target = (i % width) * height + height - 1 - Math.floor(i / width)
    rotated.set(data.subarray(i * 4, i * 4 + 4), target * 4)
  }
  for (const frame of [{ width, height, data }, { width: height, height: width, data: rotated }]) {
    const result = await detect(frame)
    assert.deepEqual(scoreTiles(result).map(t => [t.left, t.right].sort((a, b) => a - b)), [[3, 12]])
    assert.equal(result.pips.length, 15)
  }
  assert.equal((await detect({ width, height, data, visibleOnly: true })).pips.length, 15)
})

// Two rows on white, viewed obliquely. The edges disappear into one
// another and the background, leaving only the dividers and colored pips.
function whiteTable(withPips) {
  const width = 880, height = 700
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const hands = [
    [[1, 1], [0, 1], [0, 2], [0, 3], [4, 0], [5, 0], [6, 6]],
    [[6, 5], [5, 5], [3, 5], [6, 2], [5, 2], [3, 2], [4, 2]],
  ]
  for (let i = 0; i < width * height; i++) {
    const x = (i % width - width / 2) / 80
    const y = (Math.floor(i / width) - height / 2) / 80
    const u = 0.8 * x + 0.9 * y + 3.5
    const v = -0.6 * x + 0.8 * y + 2
    if (u < 0 || u >= 7 || v < 0 || v >= 4) continue
    const count = hands[Math.floor(v / 2)][Math.floor(u)][Math.floor(v) % 2]
    const a = u % 1 - 0.5, b = v % 1 - 0.5
    if (Math.abs(a) < 0.4 && Math.abs(v % 2 - 1) < 0.04) {
      data.fill(25, i * 4, i * 4 + 3)
    }
    if (!withPips) continue
    const corner = (count >= 4 || (count >= 2 && a * b > 0)) &&
      Math.hypot(Math.abs(a) - 0.29, Math.abs(b) - 0.29) < 0.1
    const middle = count === 6 ? Math.hypot(Math.abs(a) - 0.29, b) < 0.1
      : count % 2 && Math.hypot(a, b) < 0.1
    if (corner || middle) data.set(count === 6 ? [239, 170, 10] : [10, 57, 98], i * 4)
  }
  return { width, height, data }
}

test('recovers 14 touching dominoes and counts each pip once on a white table', async () => {
  const result = await detect(whiteTable(true))
  const scores = scoreTiles(result)
  assert.equal(result.pips.length, 84)
  assert.equal(scores.length, 14)
  assert.deepEqual(scores.map(t => t.total).sort((a, b) => a - b), [1, 2, 2, 3, 4, 5, 5, 6, 7, 8, 8, 10, 11, 12])
  assert.ok(scores.every(t => t.uncertain))
})

test('parallel strokes without pips or outlines are not blank tiles', async () => {
  assert.deepEqual(await detect(whiteTable(false)), { tiles: [], pips: [] })
})

function glossyDoubles() {
  const width = 920, height = 500
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 0; i < width * height; i++) {
    const x = i % width, y = Math.floor(i / width) - height / 2
    const column = Math.round((x - 160) / 300)
    const dx = x - 160 - column * 300
    const corner = 36 + column * 15
    if (Math.hypot(Math.max(0, Math.abs(dx) - 110 + corner), Math.max(0, Math.abs(y) - 220 + corner)) > corner) continue
    let value = Math.abs(dx) < 96 && Math.abs(y) < 10 ? 12 : 210
    // A 3x3 grid with two gaps for seven, one for eight, none for nine.
    for (const u of [-63, 0, 63]) {
      for (const v of [-60, 0, 60]) {
        if (u === 0 && (column === 0 && v !== 0 || column === 1 && v === 0)) continue
        const a = dx - u, b = Math.abs(y) - 110 - v
        if (Math.hypot(a, b) > 26) continue
        value = Math.hypot(a - 9, b - 8) < 5 || Math.hypot(a + 9, b - 8) < 4 ? 195 : 25
      }
    }
    data.fill(value, i * 4, i * 4 + 3)
  }
  const frame = { width, height, data }
  blur(frame)
  return frame
}

test('reads double seven, eight and nine with rounded corners and glossy pips', async () => {
  const result = await detect(glossyDoubles())
  const scores = scoreTiles(result).sort((a, b) => a.center.x - b.center.x)
  assert.deepEqual(scores.map(t => [t.left, t.right]), [[7, 7], [8, 8], [9, 9]])
  assert.equal(result.pips.length, 48)
})

// No face outline or neighboring divider. Only the bar and pips contrast
// with the background. Work in tile coordinates so orientation can vary.
function singleDivider(angle, marks) {
  const width = 480, height = 480
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const cos = Math.cos(angle), sin = Math.sin(angle)
  for (let i = 0; i < width * height; i++) {
    const dx = i % width - 240, dy = Math.floor(i / width) - 240
    const x = dx * cos + dy * sin, y = dy * cos - dx * sin
    if (Math.abs(x) < 6 && Math.abs(y) < 75) data.fill(32, i * 4, i * 4 + 3)
    for (const [mx, my] of marks) {
      if ((x - mx) ** 2 + (y - my) ** 2 < 13 ** 2) {
        data.set(x < 0 ? [225, 123, 5] : [57, 70, 84], i * 4)
      }
    }
  }
  const frame = { width, height, data }
  blur(frame)
  return frame
}

for (const angle of [-0.24, 1.38]) {
  test(`recognizes a lone 6–12 with no visible outline at angle ${angle}`, async () => {
    const marks = []
    for (const x of [-145, -90, -35]) {
      for (const y of [-54, 54]) marks.push([x, y])
    }
    for (const x of [33, 71, 109, 147]) {
      for (const y of [-54, 0, 54]) marks.push([x, y])
    }
    const result = await detect(singleDivider(angle, marks))
    assert.equal(result.pips.length, 18)
    assert.deepEqual(scoreTiles(result).map(t => [t.left, t.right, t.uncertain]), [[6, 12, true]])
  })
}

test('rejects an isolated stroke and off-center dots', async () => {
  const frame = singleDivider(0, [[-45, 38], [145, -38]])
  assert.deepEqual(await detect(frame), { tiles: [], pips: [] })
})
