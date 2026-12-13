// Android can discard the tab while the camera or file chooser is in front.
// Only keep the unsent fields. A photo, session token or command is never persisted here.
export interface PendingCapture {
  revision: string
  playerId: string
  score: string
  visibleOnly: boolean
}

const key = 'trem-mexicano:pending-capture'

export function rememberCapture(pending?: PendingCapture) {
  try {
    if (pending) sessionStorage.setItem(key, JSON.stringify(pending))
    else sessionStorage.removeItem(key)
  } catch {
    // The picker still works if session storage is unavailable.
  }
}

export function interruptedCapture(): PendingCapture | undefined {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (entry && typeof entry.revision === 'string' && typeof entry.playerId === 'string' &&
        typeof entry.score === 'string' && typeof entry.visibleOnly === 'boolean') return entry
  } catch {
    // Ignore corrupt or unavailable session storage.
  }
}
