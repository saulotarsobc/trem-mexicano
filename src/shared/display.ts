export const displayChannels = {
  toggle: 'display:toggle-fullscreen',
  state: 'display:fullscreen',
}

export interface DisplayApi {
  toggleFullScreen(): void
  onFullScreenChange(listener: (active: boolean) => void): () => void
}
