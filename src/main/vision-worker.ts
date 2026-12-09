import type { Mat } from '@techstark/opencv-js'
import { parentPort, workerData } from 'node:worker_threads'
import type { Detection, Frame } from '../shared/vision'

type OpenCv = typeof import('@techstark/opencv-js')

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
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0)
    function collectTiles() {
      cv.findContours(tileMask, tileContours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)

      for (let i = 0; i < tileContours.size(); i++) {
        const contour = tileContours.get(i)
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

    // On white backgrounds the light pieces have darker bodies and outlines.
    for (const [threshold, mode] of [[0, cv.THRESH_BINARY | cv.THRESH_OTSU], [242, cv.THRESH_BINARY_INV], [225, cv.THRESH_BINARY_INV]]) {
      cv.threshold(gray, tileMask, threshold, 255, mode)
      cv.morphologyEx(tileMask, tileMask, cv.MORPH_CLOSE, bridge)
      collectTiles()
    }
    if (!tiles.length) {
      cv.Canny(gray, tileMask, 12, 32)
      cv.morphologyEx(tileMask, tileMask, cv.MORPH_CLOSE, bridge)
      collectTiles()
    }

    if (!tiles.length) return { pips: [], tiles: 0 }
    const pixels = image.data
    const inkPixels = ink.data
    for (let i = 0; i < inkPixels.length; i++) {
      const offset = i * 4
      inkPixels[i] = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2])
    }

    cv.GaussianBlur(ink, ink, new cv.Size(3, 3), 0)
    cv.adaptiveThreshold(ink, pipMask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 15)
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
          if (Math.min(width, height) / Math.max(width, height) < 0.65 ||
              4 * Math.PI * area / perimeter ** 2 < 0.57) continue

          const { center, radius } = cv.minEnclosingCircle(contour)
          if (tiles.some(tile =>
            radius >= tile.shortSide * 0.025 && radius <= tile.shortSide * 0.19 &&
            cv.pointPolygonTest(tile.contour, center, true) > radius * 0.65,
          )) {
            pips.push({ x: center.x, y: center.y, radius })
          }
        } finally {
          contour.delete()
        }
      }
    }
    collectPips(cv.RETR_LIST)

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
