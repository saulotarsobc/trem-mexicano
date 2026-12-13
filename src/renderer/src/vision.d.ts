import type { VisionApi } from '../../shared/vision'
import type { DisplayApi } from '../../shared/display'

declare global {
  interface Window {
    vision: VisionApi
    appDisplay: DisplayApi
  }
}
