import type { Mat } from '@techstark/opencv-js'
import { parentPort, workerData } from 'node:worker_threads'
import type { Detection, Frame } from '../shared/vision'

type OpenCv = typeof import('@techstark/opencv-js')

function hasLightSurrounding(frame: Frame, x: number, y: number, radius: number) {
  if (radius < Math.max(3, Math.min(frame.width, frame.height) * 0.008) ||
      radius > Math.min(frame.width, frame.height) * 0.065 ||
      x < radius * 1.5 || y < radius * 1.5 || x + radius * 1.5 >= frame.width || y + radius * 1.5 >= frame.height) return false
  let brightSamples = 0
  let contrast = 0
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8
    const dx = Math.cos(angle) * radius
    const dy = Math.sin(angle) * radius
    const outer = (Math.round(y + dy * 1.4) * frame.width + Math.round(x + dx * 1.4)) * 4
    const inner = (Math.round(y + dy * 0.55) * frame.width + Math.round(x + dx * 0.55)) * 4
    const low = Math.min(frame.data[outer], frame.data[outer + 1], frame.data[outer + 2])
    const high = Math.max(frame.data[outer], frame.data[outer + 1], frame.data[outer + 2])
    if (low >= 135 && high - low <= 45) {
      brightSamples++
      contrast += low - Math.min(frame.data[inner], frame.data[inner + 1], frame.data[inner + 2])
    }
  }
  return brightSamples >= 7 && contrast >= brightSamples * 34
}

async function detectPips(image: Frame): Promise<Detection> {
  const module = await import('@techstark/opencv-js')
  const cv = await (module.default as OpenCv | Promise<OpenCv>)
  const rgba = cv.matFromImageData(image as ImageData)
  const gray = new cv.Mat()
  const tileMask = new cv.Mat()
  const bridge = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(7, 7))
  const pipKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3))
  const ink = new cv.Mat(image.height, image.width, cv.CV_8UC1)
  const pipMask = new cv.Mat()
  const hierarchy = new cv.Mat()
  const tileContours = new cv.MatVector()
  const pipContours = new cv.MatVector()
  const tiles: { contour: Mat; shortSide: number }[] = []

  try {
    function collectTiles(useHull = false) {
      cv.findContours(tileMask, tileContours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)

      for (let i = 0; i < tileContours.size(); i++) {
        let contour = tileContours.get(i)
        if (useHull) {
          const hull = new cv.Mat()
          cv.convexHull(contour, hull)
          contour.delete()
          contour = hull
        }
        const { center, size: { width, height } } = cv.minAreaRect(contour)
        const shortSide = Math.min(width, height)
        const longSide = Math.max(width, height)
        const area = cv.contourArea(contour)
        if (shortSide >= 22 && longSide >= shortSide * 1.4 && longSide <= shortSide * 2.65 &&
            area >= width * height * 0.72 && area <= image.width * image.height * 0.75 &&
            !tiles.some(tile => cv.pointPolygonTest(tile.contour, center, false) >= 0)) {
          tiles.push({ contour, shortSide })
        } else {
          contour.delete()
        }
      }
    }

    if (!image.visibleOnly) {
      cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
      cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0)
      // On white backgrounds the light pieces have darker bodies and outlines.
      for (const [threshold, mode] of [[0, cv.THRESH_BINARY | cv.THRESH_OTSU], [242, cv.THRESH_BINARY_INV], [225, cv.THRESH_BINARY_INV]]) {
        cv.threshold(gray, tileMask, threshold, 255, mode)
        cv.morphologyEx(tileMask, tileMask, cv.MORPH_CLOSE, bridge)
        collectTiles()
      }
      if (!tiles.length) {
        // When tile and background have similar shades, join fragments of the outline.
        const size = Math.max(7, Math.round(Math.min(image.width, image.height) * 0.035) | 1)
        const edgeBridge = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(size, size))
        try {
          cv.Canny(gray, tileMask, 12, 32)
          cv.morphologyEx(tileMask, tileMask, cv.MORPH_CLOSE, edgeBridge)
          collectTiles(true)
        } finally {
          edgeBridge.delete()
        }
      }
    }
    const visibleOnly = image.visibleOnly || !tiles.length
    const pixels = image.data
    const inkPixels = ink.data
    for (let i = 0; i < inkPixels.length; i++) {
      const offset = i * 4
      inkPixels[i] = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
    }

    cv.GaussianBlur(ink, ink, new cv.Size(3, 3), 0)
    const windowSize = visibleOnly ? Math.max(31, Math.round(Math.min(image.width, image.height) * 0.085) | 1) : 31
    cv.adaptiveThreshold(ink, pipMask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, windowSize, 15)
    const pips: Detection['pips'] = []
    function collectPips(retrieval: number) {
      cv.morphologyEx(pipMask, pipMask, cv.MORPH_OPEN, pipKernel)
      cv.findContours(pipMask, pipContours, hierarchy, retrieval, cv.CHAIN_APPROX_SIMPLE)
      for (let i = 0; i < pipContours.size(); i++) {
        const contour = pipContours.get(i)
        try {
          const area = cv.contourArea(contour)
          if (area < 7) continue

          const perimeter = cv.arcLength(contour, true)
          const { width, height } = cv.boundingRect(contour)
          if (Math.min(width, height) / Math.max(width, height) < (visibleOnly ? 0.43 : 0.65) ||
              4 * Math.PI * area / perimeter ** 2 < (visibleOnly ? 0.50 : 0.57)) continue

          const { center, radius } = cv.minEnclosingCircle(contour)
          const valid = visibleOnly
            ? area >= Math.PI * radius ** 2 * 0.37 && hasLightSurrounding(image, center.x, center.y, radius)
            : tiles.some(tile =>
                radius >= tile.shortSide * 0.025 && radius <= tile.shortSide * 0.19 &&
                cv.pointPolygonTest(tile.contour, center, true) > radius * 0.65,
              )
          if (valid) {
            pips.push({ x: center.x, y: center.y, radius })
          }
        } finally {
          contour.delete()
        }
      }
    }
    collectPips(cv.RETR_LIST)
    // A wider neighborhood uses the tile around a larger pip as the reference,
    // instead of letting bright reflections inside the pip set its threshold.
    const widerWindow = Math.max(31, Math.round(Math.min(image.width, image.height) * 0.16) | 1)
    if (widerWindow > windowSize) {
      cv.adaptiveThreshold(ink, pipMask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, widerWindow, 15)
      collectPips(cv.RETR_EXTERNAL)
    }

    // The color difference preserves yellow and orange pips even when their brightness
    // is close to the tile or their shadows merge with nearby marks.
    const colorDifference = ink.data
    for (let i = 0; i < colorDifference.length; i++) {
      const offset = i * 4
      const r = pixels[offset]
      const g = pixels[offset + 1]
      const b = pixels[offset + 2]
      colorDifference[i] = Math.max(r, g, b) - Math.min(r, g, b)
    }
    for (const threshold of [65, 110]) {
      cv.threshold(ink, pipMask, threshold, 255, cv.THRESH_BINARY)
      collectPips(cv.RETR_EXTERNAL)
    }
    // Glossy pips can contain small circular highlights. Keep the outer mark.
    const distinctPips: Detection['pips'] = []
    for (const pip of pips.sort((a, b) => b.radius - a.radius)) {
      if (!distinctPips.some(other => Math.hypot(pip.x - other.x, pip.y - other.y) < other.radius)) {
        distinctPips.push(pip)
      }
    }
    return { pips: distinctPips, tiles: tiles.length }
  } finally {
    for (const tile of tiles) tile.contour.delete()
    for (const resource of [rgba, gray, tileMask, bridge, pipKernel, ink, pipMask, hierarchy, tileContours, pipContours]) resource.delete()
  }
}

parentPort!.postMessage(await detectPips(workerData))
