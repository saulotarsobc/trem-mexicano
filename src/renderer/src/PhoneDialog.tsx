import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Image, QrCode, Unplug } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { PhotoResult, PhoneNetwork } from '../../shared/phone'
import { describeCapture, paintCapture } from '../../shared/capture'
import { Modal } from './Modal'

export function PhoneDialog({ mode, onClose, onStop, onSwitch }: {
  mode: 'waiting' | 'active' | 'settings'
  onClose: () => void
  onStop: () => void
  onSwitch: () => void
}) {
  const [networks, setNetworks] = useState<PhoneNetwork[]>([])
  const [host, setHost] = useState('')
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [result, setResult] = useState<PhotoResult>()
  const [preview, setPreview] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const [message, setMessage] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const found = result && (result.detection.tiles.length > 0 || result.detection.pips.length > 0)

  useEffect(() => {
    window.phone.networks().then(list => {
      setNetworks(list)
      setHost(list[0].address)
    }).catch(() => setFailed(true))
  }, [])

  useEffect(() => {
    if (!host) return
    let active = true
    setFailed(false)
    setCopied(false)
    setUrl('')
    setCopyError(false)
    setResult(undefined)
    const unsubscribe = window.phone.onResult(setResult)
    window.phone.start(host).then(link => {
      if (active) setUrl(link)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => {
      active = false
      unsubscribe()
      window.phone.stop()
    }
  }, [host])

  useEffect(() => {
    if (!result || !canvas.current) return
    const { frame, detection } = result
    const image = new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height)
    const scores = paintCapture(canvas.current.getContext('2d')!, image, detection, false)
    setMessage(describeCapture(scores, detection.pips.length))
  }, [result, preview, mode])

  if (mode === 'active') return null
  return <Modal title={preview ? 'Última foto do celular' : mode === 'settings' ? 'Conexão com o celular' : 'Conectar celular'} onClose={onClose} wide>
    {result && preview ? <>
      <div className="camera-view">
        <canvas ref={canvas} width={result.frame.width} height={result.frame.height} aria-label="Última foto analisada" />
      </div>
      <p className="capture-message" role="status">{found ? message : 'Nada identificado. Tente tirar outra foto com mais luz.'}</p>
    </> : <div className="phone-connect">
      {url && <QRCodeSVG value={url} marginSize={4} size={248} title="QR Code para abrir o contador" />}
      <div>
        {networks.length > 0 && <div className="camera-toolbar">
          <label>Rede do computador
            <select value={host} onChange={event => {
              onSwitch()
              setHost(event.target.value)
            }}>
              {networks.map(n => <option key={n.address} value={n.address}>{n.name} · {n.address}</option>)}
            </select>
          </label>
        </div>}
        {failed ? <p role="alert" className="field-error">Não foi possível iniciar o servidor. Verifique a rede e reabra esta janela.</p>
          : !url ? <p role="status">Iniciando o servidor…</p> : <>
            <p>{host === '127.0.0.1' ? 'Para testar neste computador, copie o link e abra no navegador.'
              : 'Conecte o celular ao mesmo Wi-Fi e leia o QR Code com a câmera.'}</p>
            <p className="camera-help">Quem tiver o link pode controlar e reiniciar a partida. Use uma rede de confiança, pois a conexão HTTP não é criptografada.</p>
            <button className="button button-outline" onClick={async () => {
              try {
                await navigator.clipboard.writeText(url)
                setCopied(true)
              } catch {
                setCopyError(true)
              }
            }}>{copied ? <Check /> : <Copy />} {copied ? 'Link copiado' : 'Copiar link'}</button>
            {copyError && <input aria-label="Link da sessão" readOnly value={url} onFocus={e => e.target.select()} />}
          </>}
      </div>
    </div>}
    <div className="dialog-actions">
      {result && <button className="button button-outline" onClick={() => setPreview(!preview)}>
        {preview ? <><QrCode /> Ver QR Code</> : <><Image /> Última foto</>}
      </button>}
      <button className="button button-outline" onClick={onStop}><Unplug /> Encerrar conexão</button>
      {mode === 'settings' && <button className="button button-primary" onClick={() => {
        setPreview(false)
        onClose()
      }}>Voltar ao placar</button>}
    </div>
  </Modal>
}
