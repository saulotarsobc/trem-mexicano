import { insideHalf, readTiles } from './tiles.ts'
import { parentPort, workerData } from 'node:worker_threads'
import jpeg from 'jpeg-js'
import type { Photo } from '../shared/phone.ts'
import { side, type Detection, type Frame } from '../shared/vision.ts'

type OpenCv = typeof import('@techstark/opencv-js')

const directions = Array.from({ length: 24 }, (_, i) => {
  const angle = i * Math.PI / 12
  return { dx: Math.cos(angle), dy: Math.sin(angle) }
})

function hasPipAppearance(frame: Frame, x: number, y: number, radius: number) {
  const { width, height, data } = frame
  if (x < radius || y < radius || x + radius >= width || y + radius >= height) return false

  const low = (i: number) => Math.min(data[i], data[i + 1], data[i + 2])
  const high = (i: number) => Math.max(data[i], data[i + 1], data[i + 2])
  let matchingEdges = 0
  let rimEdges = 0
  let shadedEdges = 0
  for (const { dx, dy } of directions) {
    // A rectified tile can end just beyond the ink. Skip rays that would
    // sample outside the face, without discarding the entire pip.
    const ox = x + dx * radius * 1.4, oy = y + dy * radius * 1.4
    if (ox < 0 || oy < 0 || ox >= width - 0.5 || oy >= height - 0.5) continue
    const offset = (scale: number) =>
      (Math.round(y + dy * radius * scale) * width + Math.round(x + dx * radius * scale)) * 4
    const outer = (Math.round(oy) * width + Math.round(ox)) * 4
    const face = low(outer)
    if (face < 135 || high(outer) - face > 45) continue

    const inner = offset(0.55)
    const ink = low(inner)
    const contrast = face - ink
    // A glossy gray pip can be bright in the middle. Look for a darker rim
    // followed by a sharp rise to the face. Flat gray spots lack this shading.
    const rim = Math.min(low(offset(0.8)), low(offset(0.9)), low(offset(1)))
    const outside = low(offset(1.22))
    if (face - rim >= 44 && outside - rim >= (face - rim) * 0.6) {
      rimEdges++
      if (ink - rim >= 8) shadedEdges++
    }

    // Keep the stronger contrast requirement for plain neutral marks.
    if (contrast < 34 || (high(inner) - ink < 50 && ink > face * 0.57)) continue

    // A real rim has a sharp transition at a consistent radius. Shadows fade
    // gradually and the gap between rounded corners narrows along the diagonals.
    const rise = outside - low(offset(0.78))
    if (rise >= contrast * 0.6) matchingEdges++
  }
  return matchingEdges >= 14 || (rimEdges >= 16 && shadedEdges >= 8)
}

async function detectPips(image: Frame): Promise<Detection> {
  const module = await import('@techstark/opencv-js')
  const cv = await (module.default as OpenCv | Promise<OpenCv>)
  if (image.visibleOnly) return { tiles: [], pips: readPips(cv, image) }
  return readTiles(cv, image, face => readPips(cv, face))
}

function readPips(cv: OpenCv, image: Frame) {
  const visibleOnly = image.visibleOnly
  const pipKernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3))
  const ink = new cv.Mat(image.height, image.width, cv.CV_8UC1)
  const pipMask = new cv.Mat()
  const hierarchy = new cv.Mat()
  const pipContours = new cv.MatVector()
  try {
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
            ? radius >= Math.max(3, Math.min(image.width, image.height) * 0.008) &&
              radius <= Math.min(image.width, image.height) * 0.065 && area >= Math.PI * radius ** 2 * 0.37
            : insideHalf(center.x, center.y, radius)
          if (valid && hasPipAppearance(image, center.x, center.y, radius)) {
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
    // On a normalized face a pip can span 32% of a half. A window of
    // half the side reaches the light surface even for those large pips.
    const widerWindow = visibleOnly
      ? Math.max(31, Math.round(Math.min(image.width, image.height) * 0.16) | 1)
      : (side / 2) | 1
    if (widerWindow > windowSize) {
      cv.adaptiveThreshold(ink, pipMask, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, widerWindow, 15)
      collectPips(cv.RETR_EXTERNAL)
    }

    // Give the light space around closely packed gray pips more weight than
    // Gaussian thresholding does, so their faint contours stay closed.
    cv.adaptiveThreshold(ink, pipMask, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, windowSize, 10)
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
    return distinctPips
  } finally {
    for (const resource of [pipKernel, ink, pipMask, hierarchy, pipContours]) resource.delete()
  }
}

function decodePhoto({ jpeg: bytes, visibleOnly }: Photo): Frame | null {
  try {
    const { data, width, height } = jpeg.decode(bytes, {
      useTArray: true, maxResolutionInMP: 1.64, maxMemoryUsageInMB: 64, tolerantDecoding: false,
    })
    if (width < 1 || height < 1 || width > 1280 || height > 1280) return null
    return { data: new Uint8ClampedArray(data.buffer), width, height, visibleOnly }
  } catch {
    return null
  }
}

if ('jpeg' in workerData) {
  const frame = decodePhoto(workerData)
  if (!frame) parentPort!.postMessage(null)
  else parentPort!.postMessage({ frame, detection: await detectPips(frame) }, [frame.data.buffer as ArrayBuffer])
} else {
  parentPort!.postMessage(await detectPips(workerData))
}
