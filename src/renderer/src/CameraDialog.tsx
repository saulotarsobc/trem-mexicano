import { useEffect, useRef, useState } from 'react'
import { Camera, Check, RotateCcw } from 'lucide-react'
import { Modal } from './Modal'
import { validScore } from './game'

export function CameraDialog({ playerName, onClose, onSave }: {
  playerName: string
  onClose: () => void
  onSave: (score: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [captured, setCaptured] = useState(false)
  const [busy, setBusy] = useState(false)
  const [score, setScore] = useState('')
  const [message, setMessage] = useState('')
  const [cameraError, setCameraError] = useState('')
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let stream: MediaStream | undefined
    let listRequest = 0
    const mediaDevices = navigator.mediaDevices
    const video = videoRef.current!
    setReady(false)
    setCameraError('')

    async function refreshCameras() {
      const request = ++listRequest
      try {
        const devices = await mediaDevices.enumerateDevices()
        if (active && request === listRequest) setCameras(devices.filter(device => device.kind === 'videoinput' && device.deviceId && device.deviceId !== 'default'))
      } catch {
        // A prévia pode funcionar mesmo que o sistema não forneça a lista de dispositivos.
      }
    }

    function onCameraEnded() {
      setReady(false)
      setCameraError('A câmera foi desconectada. Selecione outra ou tente reconectar.')
    }

    async function openCamera() {
      try {
        stream = await mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            ...(cameraId && { deviceId: { exact: cameraId } }),
          },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        stream.getVideoTracks().forEach(track => track.addEventListener('ended', onCameraEnded))
        video.srcObject = stream
        await video.play()
        if (active) setReady(true)
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop())
        if (!active) return
        const name = error instanceof DOMException ? error.name : ''
        if (name === 'NotAllowedError') setCameraError('O acesso à câmera foi negado. Verifique as permissões do sistema e tente novamente.')
        else if (name === 'NotFoundError' || name === 'OverconstrainedError') setCameraError('Essa câmera está indisponível. Conecte uma câmera ou selecione outra.')
        else if (name === 'NotReadableError') setCameraError('Não foi possível usar essa câmera. Ela pode estar ocupada por outro aplicativo.')
        else setCameraError('Não foi possível abrir a câmera. Selecione outra ou tente reconectar.')
      } finally {
        if (active) void refreshCameras()
      }
    }
    void refreshCameras()
    mediaDevices?.addEventListener('devicechange', refreshCameras)
    void openCamera()
    return () => {
      active = false
      mediaDevices?.removeEventListener('devicechange', refreshCameras)
      stream?.getTracks().forEach(track => {
        track.removeEventListener('ended', onCameraEnded)
        track.stop()
      })
      video.srcObject = null
    }
  }, [cameraId, attempt])

  async function capture() {
    const video = videoRef.current!
    const canvas = canvasRef.current!
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context || video.readyState < 2 || !video.videoWidth) return
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    setCaptured(true)
    setBusy(true)
    setScore('')
    setMessage('Analisando a captura…')

    try {
      const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height)
      const { pips, tiles } = await window.vision.detectPips({ width, height, data })
      if (!tiles) {
        setMessage('Nenhuma peça clara identificada. Ajuste a luz e o fundo ou digite a pontuação.')
        return
      }
      context.strokeStyle = '#51ec83'
      context.lineWidth = Math.max(2, canvas.width / 450)
      for (const { x, y, radius } of pips) {
        context.beginPath()
        context.arc(x, y, radius + 3, 0, Math.PI * 2)
        context.stroke()
      }
      setScore(String(pips.length))
      const pointsLabel = pips.length === 1 ? 'ponto' : 'pontos'
      const tilesLabel = tiles === 1 ? 'peça' : 'peças'
      setMessage(`A câmera sugeriu ${pips.length} ${pointsLabel} em ${tiles} ${tilesLabel}. Confira as marcações e ajuste o total se precisar.`)
    } catch (error) {
      console.error('Falha ao analisar a imagem', error)
      setMessage('Não foi possível analisar a captura. Você pode digitar a pontuação.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Capturar peças de ${playerName}`} onClose={onClose} wide>
      <p className="camera-help">Coloque as peças claras separadas sobre um fundo escuro e fosco. Aponte a câmera de cima, com luz uniforme e sem reflexos.</p>
      <div className="camera-toolbar">
        <label>
          Câmera
          <select value={cameraId} disabled={busy} onChange={event => {
            setCameraId(event.target.value)
            if (captured) setScore('')
            setCaptured(false)
            setMessage('')
          }}>
            <option value="">Padrão do sistema</option>
            {cameraId && !cameras.some(camera => camera.deviceId === cameraId) &&
              <option value={cameraId}>Câmera selecionada indisponível</option>}
            {cameras.map((camera, index) => <option key={camera.deviceId} value={camera.deviceId}>{camera.label || `Câmera ${index + 1}`}</option>)}
          </select>
        </label>
        {cameraError && <button type="button" className="button button-outline" disabled={busy} onClick={() => setAttempt(value => value + 1)}>
          <RotateCcw size={17} /> Tentar novamente
        </button>}
      </div>
      <div className="camera-view">
        <video ref={videoRef} muted playsInline hidden={captured || !ready} />
        <canvas ref={canvasRef} hidden={!captured} aria-label="Peças capturadas com as bolinhas detectadas destacadas" />
        {!ready && !captured && <div className="camera-placeholder" role="status"><Camera size={28} />{cameraError || 'Conectando à câmera…'}</div>}
      </div>
      {message && <p className="capture-message" role="status">{message}</p>}
      <form onSubmit={event => {
        event.preventDefault()
        if (validScore(score) && !busy) onSave(score)
      }}>
        <div className="camera-fields">
          <label>Pontos conferidos<input value={score} inputMode="numeric" placeholder="—" disabled={busy} aria-invalid={score !== '' && !validScore(score)} onChange={event => setScore(event.target.value)} /></label>
        </div>
        {score !== '' && !validScore(score) && <p className="field-error">Informe um número inteiro de 0 a 1092.</p>}
        <div className="dialog-actions camera-actions">
          {captured ? (
            <button type="button" className="button button-outline" disabled={busy || !ready} onClick={() => {
              setCaptured(false)
              setMessage('')
              setScore('')
            }}><RotateCcw size={17} /> Refazer captura</button>
          ) : <button type="button" className="button button-outline" disabled={!ready} onClick={() => void capture()}><Camera size={17} /> Capturar</button>}
          <button className="button button-primary" disabled={busy || !validScore(score)}><Check size={17} /> Aplicar pontuação</button>
        </div>
      </form>
    </Modal>
  )
}
