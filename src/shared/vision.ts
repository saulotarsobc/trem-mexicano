export const detectChannel = 'vision:detect-pips'

export interface Frame {
  width: number
  height: number
  data: Uint8ClampedArray
  visibleOnly?: boolean
}

export interface Point {
  x: number
  y: number
}

export interface Pip extends Point {
  radius: number
}

export interface Tile {
  corners: Point[]
  center: Point
  toFace: number[]
  uncertain: boolean
}

export interface Detection {
  pips: Pip[]
  tiles: Tile[]
}

export const side = 128

export function project(m: ArrayLike<number>, { x, y }: Point): Point {
  const w = m[6] * x + m[7] * y + m[8]
  return {
    x: (m[0] * x + m[1] * y + m[2]) / w,
    y: (m[3] * x + m[4] * y + m[5]) / w,
  }
}

// Double-twelve patterns usually have a matching pip across the center.
export function balancedHalf(points: Point[]) {
  return points.length <= 12 && points.every(p =>
    points.some(q => Math.hypot(p.x + q.x - side, p.y + q.y - side) < side * 0.22))
}

// Recompute from the current marks so edits and automatic counts stay in sync.
export function scoreTiles({ tiles, pips }: Detection) {
  const groups = tiles.map(tile => ({ tile, halves: [Array<Point>(), Array<Point>()] }))
  for (const pip of pips) {
    for (const { tile, halves } of groups) {
      const { x, y } = project(tile.toFace, pip)
      if (x >= 0 && x < side * 2 && y >= 0 && y < side) {
        halves[x < side ? 0 : 1].push({ x: x % side, y })
        break
      }
    }
  }
  return groups.map(({ tile, halves }) => {
    const uncertain = tile.uncertain || halves.some(points => !balancedHalf(points))
    const [left, right] = halves.map(points => points.length)
    return { ...tile, uncertain, left, right, total: left + right }
  })
}

export interface VisionApi {
  detectPips: (frame: Frame) => Promise<Detection>
}
