import { useRef, useState, type ChangeEvent } from 'react'
import { Camera, Check, CircleSlash, Images, RotateCcw } from 'lucide-react'
import { Dominoes } from '../renderer/src/TableArt'
import { validScore } from '../renderer/src/game'
import { roundStatus } from '../shared/remote'
import type { useGame } from './useGame'
import { paintMarks } from '../shared/capture'
import { rememberCapture, type PendingCapture } from './captureSession'
import { compressPhoto, drawPhoto, loadPhoto } from './photo'
import { LiveCamera } from './LiveCamera'
import type { Detection } from '../shared/vision'

const token = location.hash.slice(1)

export function Counter({ control, recovery, playerId, busy, setBusy, select, done }: {
  control: ReturnType<typeof useGame>
  recovery?: PendingCapture
  playerId: string
  busy: boolean
  setBusy: (busy: boolean) => void
  select: (id: string) => void
  done: () => void
}) {
  const { game, revision } = control.state!
  const { finished, activePlayers, pendingPlayers, roundNumber } = roundStatus(game)
  const [openedAt] = useState(recovery?.revision ?? revision)
  const player = activePlayers.find(p => p.id === playerId)
  const [score, setScore] = useState(recovery?.score ?? game.draft[playerId] ?? '')
  const next = pendingPlayers.find(p => p.id !== playerId)
  const stale = Boolean(playerId && openedAt !== revision)
  const editing = validScore(game.draft[playerId])
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const photo = useRef<Blob | null>(null)
  const [live, setLive] = useState(false)
  const [interrupted, setInterrupted] = useState(Boolean(recovery))
  const [visibleOnly, setVisibleOnly] = useState(recovery?.visibleOnly ?? false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Detection>()
  const count = result?.pips.length ?? 0
  const tiles = result?.tiles.length ?? 0
  const hasResult = count > 0 || tiles > 0
  const disabled = busy || control.sending || !control.connected

  async function apply(value: string) {
    if (!player || stale || disabled || (value && !validScore(value))) return
    if (await control.send({ type: 'score', id: player.id, score: value }, openedAt)) {
      if (next && value && !editing) select(next.id)
      else done()
    }
  }

  async function analyze(source?: File | HTMLVideoElement, overlap = visibleOnly) {
    const view = canvas.current!
    setError('')
    setInterrupted(false)
    setResult(undefined)
    setBusy(true)
    if (source) photo.current = null
    try {
      if (source) {
        if (source instanceof HTMLVideoElement) {
          drawPhoto(view, source, source.videoWidth, source.videoHeight)
          setLive(false)
        } else {
          await loadPhoto(source, view)
        }
        photo.current = await compressPhoto(view)
      } else if (photo.current) {
        await loadPhoto(photo.current, view)
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30000)
      try {
        const response = await fetch(overlap ? '/api/detect?visibleOnly=1' : '/api/detect', {
          method: 'POST', body: photo.current, signal: controller.signal,
          headers: { Authorization: 'Bearer ' + token },
        })
        const data = await response.json()
        if (!response.ok) return setError(data.error)
        paintMarks(view.getContext('2d')!, data)
        setResult(data)
        setScore(data.tiles.length || data.pips.length ? String(data.pips.length) : '')
      } finally {
        clearTimeout(timer)
      }
    } catch {
      setError(photo.current
        ? 'Sem resposta do computador. Confira o Wi-Fi e a conexão com o placar.'
        : 'Não foi possível abrir a foto. Tente outra imagem em JPEG ou PNG.')
    } finally {
      rememberCapture()
      setBusy(false)
    }
  }

  function openPicker(input: HTMLInputElement) {
    setLive(false)
    // Release the previous canvas before Android takes Chrome into the background.
    if (canvas.current) canvas.current.width = canvas.current.height = 1
    photo.current = null
    setResult(undefined)
    setError('')
    setInterrupted(false)
    rememberCapture({ revision: openedAt, playerId, visibleOnly, score })
    input.oncancel = () => rememberCapture()
    input.click()
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void analyze(file)
    else rememberCapture()
  }

  const capture = <>
    {error && photo.current && <button disabled={disabled} onClick={() => void analyze()}><RotateCcw /> Tentar novamente</button>}
    <button className={!player || !score ? 'primary' : ''} disabled={disabled} onClick={() => {
      if (window.isSecureContext && navigator.mediaDevices) setLive(true)
      else openPicker(camera.current!)
    }}>
      <Camera /> {photo.current ? 'Tirar outra foto' : 'Tirar foto'}
    </button>
    <button disabled={disabled} onClick={() => openPicker(gallery.current!)}><Images /> Escolher da galeria</button>
    <label><input type="checkbox" checked={visibleOnly} disabled={disabled} onChange={event => {
      const checked = event.target.checked
      setVisibleOnly(checked)
      if (photo.current) void analyze(undefined, checked)
    }} />Peças sobrepostas</label>
  </>

  return <>
    <section>
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={choose} />
      <input ref={gallery} hidden type="file" accept="image/*" onChange={choose} />
      {stale ? <>
        <p role="alert">O placar mudou. Confira os lançamentos antes de escolher o jogador novamente.</p>
        <button disabled={busy} onClick={done}>Voltar à rodada</button>
      </> : <>
        {!finished && activePlayers.length > 0 && <label className="player-choice">
          Rodada {roundNumber}
          <select aria-label="Jogador" value={playerId} disabled={busy || control.sending} onChange={event => select(event.target.value)}>
            <option value="">Contagem avulsa</option>
            {activePlayers.map(p => <option key={p.id} value={p.id}>
              {p.name}{validScore(game.draft[p.id]) ? ' · ' + game.draft[p.id] + ' pts' : ''}
            </option>)}
          </select>
        </label>}
        <div className="title" role="status">
          <h1>{busy ? 'Contando pontos…' : hasResult ? count + (count === 1 ? ' ponto' : ' pontos')
            : result ? 'Nada identificado' : 'Contar peças'}</h1>
          {hasResult && <strong>{visibleOnly ? 'Pontos visíveis' : tiles + (tiles === 1 ? ' peça' : ' peças')}</strong>}
        </div>
        {live && <LiveCamera onClose={() => setLive(false)} onCapture={video => void analyze(video)}
          onFallback={() => openPicker(camera.current!)} />}
        {interrupted && <p role="alert">O navegador interrompeu a captura. Se a foto ficou salva, escolha da galeria. Caso contrário, fotografe com a câmera do aparelho e volte à galeria.</p>}
        {!player && !photo.current && !busy && !interrupted && <Dominoes />}
        <canvas ref={canvas} hidden={!photo.current && !busy} aria-label="Foto com as bolinhas e os totais de cada peça" />
        {error ? <p role="alert">{error}</p> : !busy && <p>{hasResult
          ? result?.tiles.some(tile => tile.uncertain)
            ? 'Confira as peças em amarelo. A leitura delas ficou incerta.'
            : 'Confira as marcações antes de lançar os pontos no placar.'
          : result ? 'Aproxime a câmera e tente de novo com mais luz.'
            : 'Separe as peças e fotografe de cima, com boa iluminação.'}</p>}
        {!photo.current && capture}
        {player && <form className="score-form" onSubmit={event => {
          event.preventDefault()
          if (validScore(score)) void apply(score)
        }}>
          <div className="row">
            <label>Pontos conferidos<input inputMode="numeric" placeholder="—" value={score} disabled={disabled}
              aria-invalid={score !== '' && !validScore(score)} onChange={event => setScore(event.target.value)} /></label>
            <button type="button" disabled={disabled} onClick={() => setScore('0')}><CircleSlash /> Zerar</button>
          </div>
          {score && !validScore(score) && <p role="alert">Informe um número inteiro de 0 a 1092.</p>}
          {editing && <p>Valor atual de {player.name} nesta rodada · {game.draft[player.id]} pts</p>}
          {editing && score === '' ?
            <button type="button" className="danger" disabled={disabled} onClick={() => void apply('')}>Confirmar remoção dos pontos</button> :
            <button className="primary" disabled={disabled || !validScore(score)}>
              <Check />{editing ? 'Atualizar pontos' : next ? 'Confirmar e próximo' : 'Confirmar pontos'}
            </button>}
        </form>}
        {photo.current && capture}
      </>}
    </section>
    <footer>A foto vai para o computador da mesa e não fica salva no placar.</footer>
  </>
}
