import type { Mat, MatVector } from '@techstark/opencv-js'
import { balancedHalf, project, side, type Frame, type Point, type Tile, type Pip } from '../shared/vision.ts'

type OpenCv = typeof import('@techstark/opencv-js')
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

interface Candidate {
  corners: Point[]
  rank: number
  uncertain: boolean
  inferred?: 'aligned' | 'isolated'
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
  const rect = cv.minAreaRect(contour)
  const { width, height } = rect.size
  const short = Math.min(width, height)
  const ratio = Math.max(width, height) / short
  if (short < 22 || ratio < 1.45 || ratio > 2.6 || area < width * height * 0.73) return

  const hull = new cv.Mat()
  const polygon = new cv.Mat()
  try {
    cv.convexHull(contour, hull)
    cv.approxPolyDP(hull, polygon, short * 0.13, true)
    // Rounded corners can survive simplification as extra vertices.
    // Only fit a box when the contour fills nearly all of it.
    const rounded = polygon.rows > 4
    if (polygon.rows < 4 || (rounded && area < width * height * 0.88)) return
    const points = polygon.data32S
    const vertices = rounded ? cv.RotatedRect.points(rect)
      : Array.from({ length: 4 }, (_, i) => ({ x: points[2 * i], y: points[2 * i + 1] }))
    const corners = refineCorners(cv, contour, vertices, short)
    if (distance(corners[0], corners[1]) < distance(corners[1], corners[2])) corners.push(corners.shift()!)
    // Start on the left (or top for a vertical tile) and traverse clockwise.
    const [a, b, c, d] = corners
    if (Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? a.x > b.x : a.y > b.y) corners.push(...corners.splice(0, 2))
    const taper = distance(a, d) / distance(b, c)
    if (taper < 0.55 || taper > 1.8) return
    // Prefer a directly observed quadrilateral if another pass found one.
    return { corners, rank: rounded ? area * 1.5 : area, uncertain: ratio < 1.7 || ratio > 2.3 || taper < 0.75 || taper > 1.33 }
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
    candidates.sort((a, b) => a.rank - b.rank)
    // On a white table adjacent tiles can lose all four edges. Give
    // complete outlines priority, then fill gaps using the central bars.
    cv.threshold(gray, mask, 110, 255, cv.THRESH_BINARY_INV)
    cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    return candidates.concat(fromDividers(cv, contours))
  } finally {
    for (const mat of [mask, contours, hierarchy, kernel]) mat.delete()
  }
}

function mean(points: Point[]) {
  return points.reduce((sum, p) => ({
    x: sum.x + p.x / points.length, y: sum.y + p.y / points.length,
  }), { x: 0, y: 0 })
}

function fromDividers(cv: OpenCv, contours: MatVector) {
  const bars: { center: Point; length: number; dx: number; dy: number }[] = []
  for (let i = 0; i < contours.size(); i++) {
    const contour = contours.get(i)
    try {
      const area = cv.contourArea(contour)
      if (area < 30) continue
      const { center, size: { width, height }, angle } = cv.minAreaRect(contour)
      const length = Math.max(width, height), thickness = Math.min(width, height)
      if (length < 18 || thickness < 1 || thickness > length * 0.19 || area < length * thickness * 0.7) continue
      const radians = (angle + (width < height ? 90 : 0)) * Math.PI / 180
      bars.push({ center, length, dx: Math.cos(radians), dy: Math.sin(radians) })
    } finally {
      contour.delete()
    }
  }

  const aligned: Candidate[] = []
  const isolated: Candidate[] = []
  for (const { center, length, dx, dy } of bars) {
    // A neighboring divider gives the direction and scale in perspective.
    // Look for a parallel bar one tile away, end-to-end or side-by-side.
    const across: Point[] = []
    let along: Point | undefined
    let bestOffset = 0.7
    for (const other of bars) {
      if (other.center === center || Math.abs(other.length / length - 1) > 0.22 ||
          Math.abs(other.dx * dx + other.dy * dy) < 0.98) continue
      const x = other.center.x - center.x, y = other.center.y - center.y
      const unit = (length + other.length) / 2
      const u = (x * dx + y * dy) / unit, v = (y * dx - x * dy) / unit
      // Scale the center-to-center displacement to this tile's half-extent.
      const half = length / (2 * unit)
      if (Math.abs(u) > 1 && Math.abs(u) < 1.5 && Math.abs(v) < 0.18) {
        across.push({ x: x * Math.sign(u) * half, y: y * Math.sign(u) * half })
      }
      // With perspective a diagonal neighbor can also be close to this
      // column. Prefer the best alignment as seen from both dividers.
      const offset = (Math.abs(u) + Math.abs(x * other.dx + y * other.dy) / unit) / 2
      if (Math.abs(v) > 1.8 && Math.abs(v) < 3.3 && offset < bestOffset) {
        bestOffset = offset
        along = { x: x * Math.sign(v) * half, y: y * Math.sign(v) * half }
      }
    }
    // When only one axis is observed, assume the bar covers about 5/6
    // of the width and the face has a 2:1 aspect ratio.
    const w = across.length ? mean(across) : { x: dx * length * 0.6, y: dy * length * 0.6 }
    const h = along ?? { x: -dy * length * 1.2, y: dx * length * 1.2 }
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({
      x: center.x + a * h.x + b * w.x, y: center.y + a * h.y + b * w.y,
    }))
    if (Math.abs(h.x) > Math.abs(h.y) ? h.x < 0 : h.y < 0) corners.push(...corners.splice(0, 2))
    if (across.length || along) aligned.push({ corners, rank: 0, uncertain: true, inferred: 'aligned' })
    else isolated.push({ corners, rank: 0, uncertain: true, inferred: 'isolated' })
  }
  return aligned.concat(isolated)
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

export function insideHalf(x: number, y: number, radius: number) {
  const margin = Math.max(side * 0.065, radius * 1.1)
  return radius >= side * 0.025 && radius <= side * 0.16 &&
    Math.min(x, side * 2 - x, Math.abs(side - x), y, side - y) > margin
}

// An isolated bar gives an approximate face, but no independent size or
// direction from neighbors. Cross-check the rectified marks against the
// original pixels. Only add observed pips, never synthesize missing ones.
function isolatedMarks(tile: Tile, marks: Pip[], original: Pip[]) {
  const combined = marks.slice()
  for (const pip of original) {
    const point = project(tile.toFace, pip)
    const radius = distance(point, project(tile.toFace, { x: pip.x + pip.radius, y: pip.y }))
    if (!insideHalf(point.x, point.y, radius)) continue
    if (combined.some(mark => distance(point, mark) < Math.max(radius, mark.radius))) continue
    combined.push({ ...point, radius })
  }
  // A line and arbitrary dots on a light surface aren't enough. Both halves
  // must have plausible layouts, including a possible blank on one end.
  for (const group of [combined, marks]) {
    if (!group.length) continue
    const left = group.filter(p => p.x < side)
    const right = group.filter(p => p.x >= side).map(p => ({ x: p.x - side, y: p.y }))
    if (balancedHalf(left) && balancedHalf(right)) return group
  }
  return []
}

export function readTiles(cv: OpenCv, frame: Frame, readPips: (face: Frame) => Pip[]) {
  const rgba = cv.matFromImageData(frame as ImageData)
  const gray = new cv.Mat()
  const face = new cv.Mat()
  const target = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, 2 * side, 0, 2 * side, side, 0, side])
  const tiles: Tile[] = []
  const pips: Pip[] = []
  let originalPips: Pip[] | undefined
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
    for (const { corners, uncertain, inferred } of findCandidates(cv, gray, frame)) {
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
        let marks = readPips({ width: 2 * side, height: side, data: new Uint8ClampedArray(face.data) })
        if (inferred === 'isolated') {
          originalPips ??= readPips({ ...frame, visibleOnly: true })
          marks = isolatedMarks(tile, marks, originalPips)
        }
        // Parallel strokes alone aren't enough evidence of a blank domino.
        if (inferred && !marks.length) continue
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
