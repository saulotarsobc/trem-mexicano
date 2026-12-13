import type { Mat } from '@techstark/opencv-js'
import { project, side, type Frame, type Point, type Tile, type Pip } from '../shared/vision.ts'

type OpenCv = typeof import('@techstark/opencv-js')
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

interface Candidate {
  corners: Point[]
  rank: number
  uncertain: boolean
}

// Rounded corners bias the four vertices inward. Fit each straight edge
// through its middle section, then intersect adjacent lines.
function refineCorners(cv: OpenCv, contour: Mat, corners: Point[], short: number) {
  const points = contour.data32S
  const lines = corners.map((a, i) => {
    const b = corners[(i + 1) % 4]
    const length = distance(a, b)
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
    const samples: number[] = []
    for (let j = 0; j < points.length; j += 2) {
      const x = points[j] - a.x, y = points[j + 1] - a.y
      const u = x * dx + y * dy, v = y * dx - x * dy
      if (u < length * 0.2 || u > length * 0.8 || Math.abs(v) > short * 0.14) continue
      samples.push(points[j], points[j + 1])
    }
    if (samples.length < 8) return { nx: -dy, ny: dx, c: dx * a.y - dy * a.x }
    const edge = cv.matFromArray(samples.length / 2, 1, cv.CV_32FC2, samples)
    const line = new cv.Mat()
    try {
      cv.fitLine(edge, line, cv.DIST_L2, 0, 0.01, 0.01)
      const [vx, vy, x, y] = line.data32F
      return { nx: -vy, ny: vx, c: vx * y - vy * x }
    } finally {
      line.delete()
      edge.delete()
    }
  })
  return corners.map((corner, i) => {
    const a = lines[i], b = lines[(i + 3) % 4]
    const det = a.nx * b.ny - b.nx * a.ny
    const point = { x: (a.c * b.ny - b.c * a.ny) / det, y: (a.nx * b.c - b.nx * a.c) / det }
    return distance(point, corner) < short * 0.18 ? point : corner
  })
}

function candidate(cv: OpenCv, contour: Mat, frame: Frame): Candidate | undefined {
  const area = cv.contourArea(contour)
  if (area < 700 || area > frame.width * frame.height * 0.85) return
  const { size: { width, height } } = cv.minAreaRect(contour)
  const short = Math.min(width, height)
  const ratio = Math.max(width, height) / short
  if (short < 22 || ratio < 1.45 || ratio > 2.6 || area < width * height * 0.73) return

  const hull = new cv.Mat()
  const polygon = new cv.Mat()
  try {
    cv.convexHull(contour, hull)
    cv.approxPolyDP(hull, polygon, short * 0.13, true)
    if (polygon.rows !== 4) return
    const points = polygon.data32S
    const vertices = Array.from({ length: 4 }, (_, i) => ({ x: points[2 * i], y: points[2 * i + 1] }))
    const corners = refineCorners(cv, contour, vertices, short)
    if (distance(corners[0], corners[1]) < distance(corners[1], corners[2])) corners.push(corners.shift()!)
    // Start on the left (or top for a vertical tile) and traverse clockwise.
    const [a, b, c, d] = corners
    if (Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? a.x > b.x : a.y > b.y) corners.push(...corners.splice(0, 2))
    const taper = distance(a, d) / distance(b, c)
    if (taper < 0.55 || taper > 1.8) return
    return { corners, rank: area, uncertain: ratio < 1.7 || ratio > 2.3 || taper < 0.75 || taper > 1.33 }
  } finally {
    hull.delete()
    polygon.delete()
  }
}

function findCandidates(cv: OpenCv, gray: Mat, frame: Frame) {
  const mask = new cv.Mat()
  const contours = new cv.MatVector()
  const hierarchy = new cv.Mat()
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3))
  const candidates: Candidate[] = []
  function collect(repaired = false) {
    cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_NONE)
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i)
      try {
        const tile = candidate(cv, contour, frame)
        if (tile) {
          // A closed seam may join neighboring halves. Prefer intact
          // contours of similar size over those reconstructed by closing.
          if (repaired) tile.rank *= 1.3
          candidates.push(tile)
        }
      } finally {
        contour.delete()
      }
    }
  }
  try {
    // Preserve hairline seams before attempting to close broken outlines.
    cv.adaptiveThreshold(gray, mask, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY, 15, 5)
    cv.morphologyEx(mask, mask, cv.MORPH_OPEN, kernel)
    collect()
    // A dark groove can be lighter than the gap between pieces.
    cv.threshold(gray, mask, 40, 255, cv.THRESH_BINARY)
    collect()
    for (const [threshold, mode] of [[0, cv.THRESH_BINARY | cv.THRESH_OTSU], [242, cv.THRESH_BINARY_INV], [225, cv.THRESH_BINARY_INV]]) {
      cv.threshold(gray, mask, threshold, 255, mode)
      collect()
      cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel)
      collect(true)
    }
    cv.Canny(gray, mask, 15, 45)
    cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel)
    collect(true)
    return candidates.sort((a, b) => a.rank - b.rank)
  } finally {
    for (const mat of [mask, contours, hierarchy, kernel]) mat.delete()
  }
}

function overlaps(tile: Tile, other: Tile) {
  return [other.center, ...other.corners].some(p => {
    const { x, y } = project(tile.toFace, {
      x: (other.center.x + p.x) / 2,
      y: (other.center.y + p.y) / 2,
    })
    return x >= 0 && x <= 2 * side && y >= 0 && y <= side
  })
}

function isLightFace(data: Uint8Array) {
  let light = 0
  for (let i = 0; i < data.length; i += 4) {
    const low = Math.min(data[i], data[i + 1], data[i + 2])
    if (low >= 135 && Math.max(data[i], data[i + 1], data[i + 2]) - low <= 45) light++
  }
  return light > side * side
}

export function readTiles(cv: OpenCv, frame: Frame, readPips: (face: Frame) => Pip[]) {
  const rgba = cv.matFromImageData(frame as ImageData)
  const gray = new cv.Mat()
  const face = new cv.Mat()
  const target = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, 2 * side, 0, 2 * side, side, 0, side])
  const tiles: Tile[] = []
  const pips: Pip[] = []
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
    for (const { corners, uncertain } of findCandidates(cv, gray, frame)) {
      const source = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap(p => [p.x, p.y]))
      const forward = cv.getPerspectiveTransform(source, target)
      const inverse = cv.getPerspectiveTransform(target, source)
      try {
        const back = inverse.data64F
        const center = project(back, { x: side, y: side / 2 })
        const tile = { corners, center, uncertain, toFace: Array.from(forward.data64F) }
        if (tiles.some(other => overlaps(other, tile) || overlaps(tile, other))) continue
        cv.warpPerspective(rgba, face, forward, new cv.Size(2 * side, side))
        if (!isLightFace(face.data)) continue
        const marks = readPips({ width: 2 * side, height: side, data: new Uint8ClampedArray(face.data) })
        tiles.push(tile)
        for (const mark of marks) {
          const point = project(inverse.data64F, mark)
          const edge = project(inverse.data64F, { x: mark.x + mark.radius, y: mark.y })
          pips.push({ ...point, radius: distance(point, edge) })
        }
      } finally {
        source.delete()
        forward.delete()
        inverse.delete()
      }
    }
    return { tiles, pips }
  } finally {
    for (const mat of [rgba, gray, face, target]) mat.delete()
  }
}
