import type { Detection, Frame } from './vision'
import type { GameCommand, GameState } from './remote'

export const phoneChannels = {
  networks: 'phone:networks',
  start: 'phone:start',
  stop: 'phone:stop',
  result: 'phone:result',
  game: 'phone:game',
  reply: 'phone:reply',
}

export type Snapshot = GameState & { revision: string }
export type GameRequest = { revision: string, command: GameCommand } | null
export type GameReply = { state: Snapshot, error?: string }

export interface PhoneNetwork {
  name: string
  address: string
}

export interface Photo {
  jpeg: Uint8Array
  visibleOnly: boolean
}

export interface PhotoResult {
  frame: Frame
  detection: Detection
}

export interface PhoneApi {
  networks: () => Promise<PhoneNetwork[]>
  start: (address: string) => Promise<string>
  stop: () => void
  onResult: (listener: (result: PhotoResult) => void) => () => void
  onGame: (listener: (request: GameRequest) => GameReply) => () => void
}
