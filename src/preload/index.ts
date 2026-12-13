import { contextBridge, ipcRenderer } from 'electron'
import { displayChannels, type DisplayApi } from '../shared/display'
import { detectChannel, type VisionApi } from '../shared/vision'
import { phoneChannels, type PhoneApi, type PhotoResult, type GameRequest } from '../shared/phone'

const phone: PhoneApi = {
  networks: () => ipcRenderer.invoke(phoneChannels.networks),
  start: host => ipcRenderer.invoke(phoneChannels.start, host),
  stop: () => ipcRenderer.send(phoneChannels.stop),
  onGame: listener => {
    const handler = (_event: Electron.IpcRendererEvent, id: number, request: GameRequest) =>
      ipcRenderer.send(phoneChannels.reply, id, listener(request))
    ipcRenderer.on(phoneChannels.game, handler)
    return () => { ipcRenderer.off(phoneChannels.game, handler) }
  },
  onResult: listener => {
    const handler = (_event: Electron.IpcRendererEvent, result: PhotoResult) => listener(result)
    ipcRenderer.on(phoneChannels.result, handler)
    return () => { ipcRenderer.off(phoneChannels.result, handler) }
  },
}
contextBridge.exposeInMainWorld('phone', phone)

const vision: VisionApi = { detectPips: frame => ipcRenderer.invoke(detectChannel, frame) }
contextBridge.exposeInMainWorld('vision', vision)

const display: DisplayApi = {
  toggleFullScreen: () => ipcRenderer.send(displayChannels.toggle),
  onFullScreenChange: listener => {
    const handler = (_event: Electron.IpcRendererEvent, active: boolean) => listener(active)
    ipcRenderer.on(displayChannels.state, handler)
    ipcRenderer.send(displayChannels.state)
    return () => { ipcRenderer.off(displayChannels.state, handler) }
  },
}
contextBridge.exposeInMainWorld('appDisplay', display)
