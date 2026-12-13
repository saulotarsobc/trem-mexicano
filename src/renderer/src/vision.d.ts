import type { VisionApi } from '../../shared/vision'
import type { DisplayApi } from '../../shared/display'
import type { PhoneApi } from '../../shared/phone'

declare global {
  interface Window {
    vision: VisionApi
    appDisplay: DisplayApi
    phone: PhoneApi
  }
}
