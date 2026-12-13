import { app, BrowserWindow, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import windowIcon from '../renderer/public/icon.png?asset'
import { displayChannels } from '../shared/display'
import { detectChannel, type Detection, type Frame } from '../shared/vision'

const rendererPath = join(import.meta.dirname, '../renderer/index.html')
const devUrl = process.env.ELECTRON_RENDERER_URL

function isAppUrl(url: string) {
  return devUrl && URL.canParse(url)
    ? new URL(url).origin === new URL(devUrl).origin
    : url === pathToFileURL(rendererPath).href
}

function openWindow() {
  const window = new BrowserWindow({
    width: 1320,
    height: 910,
    minWidth: 680,
    minHeight: 600,
    title: 'Trem Mexicano',
    icon: windowIcon,
    backgroundColor: '#faf2de',
    fullscreen: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  const reportFullScreen = () => window.webContents.send(displayChannels.state, window.isFullScreen())
  const toggleFullScreen = () => window.setFullScreen(!window.isFullScreen())
  window.on('enter-full-screen', reportFullScreen)
  window.on('leave-full-screen', reportFullScreen)
  window.webContents.ipc.on(displayChannels.state, reportFullScreen)
  window.webContents.ipc.on(displayChannels.toggle, event => {
    if (event.senderFrame === window.webContents.mainFrame && isAppUrl(event.senderFrame.url)) toggleFullScreen()
  })
  window.webContents.on('before-input-event', (event, input) => {
    if (input.key !== 'F11' || input.type !== 'keyDown') return
    event.preventDefault()
    if (!input.isAutoRepeat) toggleFullScreen()
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  void (devUrl ? window.loadURL(devUrl) : window.loadFile(rendererPath))
}

function analyzeFrame(frame: Frame): Promise<Detection> {
  const worker = new Worker(join(import.meta.dirname, 'vision-worker.js'), { workerData: frame })
  return new Promise<Detection>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Tempo de análise excedido')), 15000)
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => reject(new Error('Análise encerrada sem resultado')))
    worker.once('message', () => clearTimeout(timeout))
    worker.once('exit', () => clearTimeout(timeout))
  }).finally(() => {
    void worker.terminate()
  })
}

void app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.tremmexicano.app')

  ipcMain.handle(detectChannel, (event, frame: Frame) => {
    const sender = event.senderFrame
    if (!sender || sender.parent || !isAppUrl(sender.url) ||
        !frame || ![frame.width, frame.height].every(value => Number.isInteger(value) && value >= 1 && value <= 1280) ||
        (frame.visibleOnly !== undefined && typeof frame.visibleOnly !== 'boolean') ||
        !(frame.data instanceof Uint8ClampedArray) || frame.data.length !== frame.width * frame.height * 4) {
      throw new Error('Captura inválida')
    }
    return analyzeFrame(frame)
  })
  session.defaultSession.setPermissionCheckHandler((_, permission, origin, details) =>
    permission === 'media' && details.mediaType === 'video' &&
    details.isMainFrame && isAppUrl(details.requestingUrl ?? origin),
  )
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(Boolean(
      permission === 'media' && details.isMainFrame &&
      isAppUrl(details.requestingUrl || contents.getURL()) &&
      'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video',
    ))
  })
  openWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
