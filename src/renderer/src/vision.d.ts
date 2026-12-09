import type { VisionApi } from '../../shared/vision'

declare global {
  interface Window {
    vision: VisionApi
  }
}
