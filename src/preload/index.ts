import { contextBridge, ipcRenderer } from 'electron'
import { displayChannels, type DisplayApi } from '../shared/display'
import { detectChannel, type VisionApi } from '../shared/vision'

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
