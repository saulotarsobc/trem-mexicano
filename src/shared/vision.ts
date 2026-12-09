export const detectChannel = 'vision:detect-pips'

export interface Frame {
  width: number
  height: number
  data: Uint8ClampedArray
  visibleOnly?: boolean
}

interface Pip {
  x: number
  y: number
  radius: number
}

export interface Detection {
  pips: Pip[]
  tiles: number
}

export interface VisionApi {
  detectPips: (frame: Frame) => Promise<Detection>
}
