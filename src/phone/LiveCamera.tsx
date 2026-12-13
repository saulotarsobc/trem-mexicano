import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Modal } from '../renderer/src/Modal'

export function LiveCamera({ onClose, onCapture, onFallback }: {
  onClose: () => void
  onCapture: (video: HTMLVideoElement) => void
  onFallback: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let closed = false
    let stream: MediaStream | undefined
    const stop = () => stream?.getTracks().forEach(track => track.stop())
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        })
        if (closed) return stop()
        video.current!.srcObject = stream
        await video.current!.play()
      } catch {
        stop()
        if (!closed) setFailed(true)
      }
    }
    void start()
    return () => {
      closed = true
      stop()
    }
  }, [])

  return <Modal title="Fotografar peças" onClose={onClose}>
    {failed ? <p role="alert">Não foi possível abrir a câmera nesta página. Confira a permissão ou use a câmera do aparelho.</p>
      : <video ref={video} playsInline muted aria-label="Câmera traseira" onPlaying={() => setReady(true)} />}
    <div className="dialog-actions">
      {!failed && <button className="primary" disabled={!ready} onClick={() => onCapture(video.current!)}>
        <Camera /> Fotografar
      </button>}
      <button onClick={onFallback}>Usar câmera do aparelho</button>
    </div>
  </Modal>
}
