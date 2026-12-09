import { contextBridge, ipcRenderer } from 'electron'
import { detectChannel, type VisionApi } from '../shared/vision'

const vision: VisionApi = { detectPips: frame => ipcRenderer.invoke(detectChannel, frame) }
contextBridge.exposeInMainWorld('vision', vision)
