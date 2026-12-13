import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Camera, Check, RotateCcw } from 'lucide-react'
import { Modal } from './Modal'
import { validScore } from './game'
import { scoreTiles, type Detection } from '../../shared/vision'

const cameraStorageKey = 'trem-mexicano:camera:v1'

function loadCameraId() {
  try {
    return localStorage.getItem(cameraStorageKey) ?? ''
  } catch {
    return ''
  }
}

function paintCapture(context: CanvasRenderingContext2D, frame: ImageData, detection: Detection, contrast: boolean) {
  const view = contrast ? new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height) : frame
  if (contrast) {
    for (let i = 0; i < view.data.length; i += 4) {
      const minChannel = Math.min(view.data[i], view.data[i + 1], view.data[i + 2])
      const shade = (minChannel - 55) * 1.65
      view.data[i] = view.data[i + 1] = view.data[i + 2] = shade
    }
  }
  context.putImageData(view, 0, 0)
  context.fillStyle = 'rgba(63, 239, 116, 0.48)'
  for (const { x, y, radius } of detection.pips) {
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
  }
  context.save()
  context.lineJoin = 'round'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const scores = scoreTiles(detection)
  for (const { corners, center, total, uncertain } of scores) {
    const color = uncertain ? '#ffcf52' : '#57ef99'
    const [a, , , d] = corners
    const size = Math.min(Math.hypot(a.x - d.x, a.y - d.y) * 0.29, Math.max(16, frame.width * 0.022))
    context.beginPath()
    context.moveTo(a.x, a.y)
    for (const corner of corners.slice(1)) context.lineTo(corner.x, corner.y)
    context.closePath()
    const thickness = Math.max(1.5, frame.width / 400)
    context.lineWidth = thickness * 1.8
    context.strokeStyle = '#102e25'
    context.stroke()
    context.lineWidth = thickness
    context.strokeStyle = color
    context.stroke()

    context.beginPath()
    context.arc(center.x, center.y, size * 0.79, 0, Math.PI * 2)
    context.fillStyle = '#102e25'
    context.fill()
    context.stroke()
    context.font = `bold ${size}px "Segoe UI", sans-serif`
    context.fillStyle = color
    context.fillText(String(total), center.x, center.y + size * 0.05)
  }
  context.restore()
  return scores
}

function describeCapture(scores: ReturnType<typeof scoreTiles>, count: number) {
  const points = `${count} ${count === 1 ? 'ponto' : 'pontos'}`
  if (!scores.length) return `${points} na imagem. Confira as marcações antes de aplicar.`
  const extra = count - scores.reduce((sum, tile) => sum + tile.total, 0)
  const review = scores.some(tile => tile.uncertain) ? ' Confira as peças em amarelo.' : ''
  const outside = extra ? ` Marcas fora dos contornos incluídas no total: ${extra}.` : ''
  return `${points} no total. ${scores.length} ${scores.length === 1 ? 'peça identificada' : 'peças identificadas'}.${review}${outside}`
}

export function CameraDialog({ playerName, onClose, onSave }: {
  playerName: string
  onClose: () => void
  onSave: (score: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureRef = useRef<{ frame: ImageData } & Detection | null>(null)
  const [ready, setReady] = useState(false)
  const [captured, setCaptured] = useState(false)
  const [contrast, setContrast] = useState(false)
  const [visibleOnly, setVisibleOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [score, setScore] = useState('')
  const [message, setMessage] = useState('')
  const [cameraError, setCameraError] = useState('')
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState(loadCameraId)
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
    const frame = context.getImageData(0, 0, canvas.width, canvas.height)
    captureRef.current = { frame, pips: [], tiles: [] }
    paintCapture(context, frame, captureRef.current, contrast)
    setCaptured(true)
    setBusy(true)
    setMessage('Contando as bolinhas…')

    try {
      const { width, height, data } = frame
      const { pips, tiles } = await window.vision.detectPips({ width, height, data, visibleOnly })
      if (!tiles.length && !pips.length) {
        setMessage(visibleOnly ? 'Nenhum ponto visível. Ajuste a iluminação ou marque os pontos na imagem.'
          : 'Nenhuma peça identificada. Separe as peças e tente de novo ou marque os pontos na imagem.')
        return
      }
      captureRef.current = { frame, pips, tiles }
      const scores = paintCapture(context, frame, captureRef.current, contrast)
      setScore(String(pips.length))
      setMessage(describeCapture(scores, pips.length))
    } catch (error) {
      console.error('Falha ao analisar a imagem', error)
      setMessage('Não foi possível analisar a captura. Você pode digitar a pontuação.')
    } finally {
      setBusy(false)
    }
  }

  function editMark(event: MouseEvent<HTMLCanvasElement>) {
    const capture = captureRef.current
    if (!captured || busy || !capture) return
    const canvas = event.currentTarget
    const context = canvas.getContext('2d')
    const bounds = canvas.getBoundingClientRect()
    if (!context || !bounds.width || !bounds.height) return

    const { frame, pips } = capture
    const x = (event.clientX - bounds.left) * frame.width / bounds.width
    const y = (event.clientY - bounds.top) * frame.height / bounds.height
    let closestIndex = -1
    let closestDistance = Infinity
    for (const [index, pip] of pips.entries()) {
      const distance = Math.hypot(x - pip.x, y - pip.y)
      if (distance < closestDistance) {
        closestIndex = index
        closestDistance = distance
      }
    }

    const closest = pips[closestIndex]
    const updated = closest && closestDistance <= closest.radius
      ? pips.filter((_, index) => index !== closestIndex)
      : [...pips, { x, y, radius: closest?.radius ?? Math.max(4, Math.min(frame.width, frame.height) * 0.025) }]
    captureRef.current = { ...capture, pips: updated }
    const scores = paintCapture(context, frame, captureRef.current, contrast)
    setScore(String(updated.length))
    setMessage(describeCapture(scores, updated.length))
  }

  return (
    <Modal title={`Capturar peças de ${playerName}`} onClose={onClose} wide>
      <p className="camera-help">Separe as peças sobre uma superfície lisa e aponte a câmera de cima. Use <strong>Contar pontos</strong> para preencher o total automaticamente. Você pode corrigir ou digitar o valor no campo abaixo.</p>
      <div className="camera-toolbar">
        <label>
          Câmera
          <select value={cameraId} disabled={busy} onChange={event => {
            const selectedCameraId = event.target.value
            setCameraId(selectedCameraId)
            try {
              localStorage.setItem(cameraStorageKey, selectedCameraId)
            } catch (error) {
              console.warn('Não foi possível salvar a preferência de câmera', error)
            }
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
      <label className="camera-overlap-option">
        <input type="checkbox" checked={visibleOnly} disabled={captured || busy}
          onChange={event => setVisibleOnly(event.target.checked)} />
        Peças sobrepostas (contar pontos visíveis)
      </label>
      <div className="camera-view">
        <video ref={videoRef} muted playsInline hidden={captured || !ready} />
        <canvas ref={canvasRef} hidden={!captured} aria-label="Captura com as bolinhas marcadas e a pontuação de cada peça reconhecida"
          aria-describedby={captured && !busy ? 'edit-capture-hint' : undefined}
          className={captured && !busy ? 'editable-capture' : undefined} onClick={editMark} />
        {!ready && !captured && <div className="camera-placeholder" role="status"><Camera size={28} />{cameraError || 'Conectando à câmera…'}</div>}
      </div>
      {captured && !busy && <p id="edit-capture-hint" className="camera-help capture-edit-hint">Clique numa bolinha sem marca para adicionar um ponto ou numa marca verde para removê-la.</p>}
      {captured && <button type="button" className="button button-outline capture-contrast"
        aria-pressed={contrast} disabled={busy} onClick={() => {
          const capture = captureRef.current
          const context = canvasRef.current?.getContext('2d')
          if (!capture || !context) return
          setContrast(!contrast)
          paintCapture(context, capture.frame, capture, !contrast)
        }}>Realçar contraste</button>}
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
            }}><RotateCcw size={17} /> Recontar</button>
          ) : <button type="button" className="button button-outline" disabled={!ready} onClick={() => void capture()}><Camera size={17} /> Contar pontos</button>}
          <button className="button button-primary" disabled={busy || !validScore(score)}><Check size={17} /> Aplicar pontuação</button>
        </div>
      </form>
    </Modal>
  )
}
