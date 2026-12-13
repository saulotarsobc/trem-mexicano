import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Camera, ChartNoAxesCombined, Check, ChevronRight, Crown, Flag, ListChecks,
  Plus, RotateCcw, Trophy, UserMinus, UserPlus,
} from 'lucide-react'
import { Modal } from '../renderer/src/Modal'
import { PlayerDialog } from '../renderer/src/PlayerDialog'
import { Dominoes, Poster } from '../renderer/src/TableArt'
import { getStandings, roundLimit, validScore, type Player } from '../renderer/src/game'
import { playerNameError, roundStatus, type GameCommand } from '../shared/remote'
import { Counter } from './Counter'
import { interruptedCapture, rememberCapture, type PendingCapture } from './captureSession'
import { useGame } from './useGame'
import './styles.css'

type View = 'round' | 'standings' | { playerId: string, recovery?: PendingCapture }
type Confirmation = { title: string, summary: string, label: string, command: GameCommand, revision: string }

function Remote() {
  const control = useGame()
  const { state, connected, sending, send, error, refresh } = control
  const [view, setView] = useState<View>(() => {
    const recovery = interruptedCapture()
    return recovery ? { playerId: recovery.playerId, recovery } : 'round'
  })
  const [analyzing, setAnalyzing] = useState(false)
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<{ player: Player, revision: string }>()
  const [confirm, setConfirm] = useState<Confirmation>()
  const disabled = !connected || sending
  useEffect(() => { window.scrollTo(0, 0) }, [view])
  useEffect(() => { rememberCapture() }, [])
  const warning = error && <div className="warning" role="alert">
    {error}
    {!connected && <button onClick={() => refresh()}><RotateCcw /> Reconectar</button>}
  </div>
  if (!state) return <section>{warning || <p role="status">Conectando ao placar…</p>}</section>

  const { game, showChart, revision } = state
  const { activePlayers, allRoundsClosed, wonByWithdrawal, finished, roundNumber, pendingPlayers,
    filled, complete, canReopen } = roundStatus(game)
  const standings = getStandings(game)
  const leaders = standings.filter(p => p.position === 1).map(p => p.name)
  const showPositions = finished || game.showLiveStandings
  const standingsByPlayer = new Map(standings.map(player => [player.id, player]))
  const displayedStandings = showPositions ? standings : game.players.map(player => standingsByPlayer.get(player.id)!)
  const StandingsList = showPositions ? 'ol' : 'ul'
  const closeLabel = roundNumber === roundLimit ? 'Encerrar partida' : 'Fechar rodada'
  const nameError = playerNameError(game.players, name)
  const select = (playerId: string) => setView({ playerId })

  async function execute(command: GameCommand) {
    if (!confirm) return
    const ok = await send(command, confirm.revision)
    setConfirm(undefined)
    if (ok) {
      if (command.type === 'reset') setName('')
      if (command.type !== 'live-standings') setView('round')
    }
  }

  return <>
    {typeof view !== 'object' && <Poster />}
    <nav aria-label="Controle da partida">
      <button disabled={sending || analyzing} aria-pressed={view === 'round'} onClick={() => setView('round')}><ListChecks /> Rodada</button>
      <button disabled={sending || analyzing} aria-pressed={typeof view === 'object'} onClick={() => {
        if (typeof view !== 'object') select(finished ? '' : pendingPlayers[0]?.id ?? '')
      }}><Camera /> Contar</button>
      <button disabled={sending || analyzing} aria-pressed={view === 'standings'} onClick={() => setView('standings')}><Trophy /> Placar</button>
    </nav>
    {warning}
    {typeof view === 'object' && <Counter key={view.playerId} playerId={view.playerId} recovery={view.recovery} control={control}
      busy={analyzing} setBusy={setAnalyzing} select={select} done={() => setView('round')} />}
    {view === 'round' && <section>
      <div className="title">
        <h1>{finished ? 'Partida encerrada' : game.players.length ? 'Rodada ' + roundNumber + ' de ' + roundLimit : 'Quem vai jogar?'}</h1>
        {!finished && activePlayers.length > 0 && <strong>{filled} de {activePlayers.length}</strong>}
      </div>
      {finished ? <>
        <p>{wonByWithdrawal ? 'Vitória por desistência' : leaders.length > 1 ? 'Empate em primeiro lugar' : 'Vitória'} · <strong>{leaders.join(', ')}</strong></p>
        <button className="primary" onClick={() => setView('standings')}><Trophy /> Conferir placar</button>
      </> : !game.players.length ? <>
        <Dominoes />
        <p>Adicione pelo menos dois jogadores para começar.</p>
      </> : <>
        <progress aria-label="Jogadores com pontuação" value={filled} max={activePlayers.length || 1} />
        {activePlayers.length > 0 && <p>Toque no nome para fotografar as peças ou digitar os pontos.</p>}
        <div className="list">
          {activePlayers.map(p => <button key={p.id} disabled={disabled} onClick={() => select(p.id)}
            aria-label={'Lançar pontos de ' + p.name}>
            <span>{p.name}</span>
            {validScore(game.draft[p.id]) ? <strong>{game.draft[p.id]} pts</strong> : <Camera aria-hidden="true" />}
            <ChevronRight aria-hidden="true" />
          </button>)}
        </div>
        {game.players.length > activePlayers.length && <button onClick={() => setView('standings')}>Ver desistências no placar</button>}
      </>}
      {!game.rounds.length && !finished && <form className="row" onSubmit={async event => {
        event.preventDefault()
        if (!nameError && await send({ type: 'add', name }, revision)) setName('')
      }}>
        <input aria-label="Nome do jogador" placeholder="Nome do jogador" autoComplete="off" value={name} maxLength={40}
          disabled={disabled} onChange={event => setName(event.target.value)} />
        <button aria-label="Adicionar jogador" className={game.players.length < 2 ? 'primary' : ''} disabled={disabled || !!nameError}>
          <Plus /> Adicionar
        </button>
      </form>}
      {name.trim() && nameError && !game.rounds.length && <p role="alert">{nameError}</p>}
      {!game.players.length && <button onClick={() => select('')}><Camera /> Contar sem jogador</button>}
      {!finished && activePlayers.length >= 2 && <button className="primary" disabled={disabled || !complete}
        onClick={() => setConfirm({ title: closeLabel + '?', label: closeLabel, revision,
          summary: 'Os pontos de todos os jogadores serão registrados na rodada ' + roundNumber + '.',
          command: { type: 'close' } })}><Check /> {closeLabel}</button>}
      {canReopen && <button disabled={disabled} onClick={() => setConfirm({ title: 'Reabrir a rodada ' + game.rounds.length + '?',
        label: 'Reabrir rodada', summary: 'Os pontos voltarão a ficar disponíveis para edição.', command: { type: 'reopen' }, revision })}>
        <RotateCcw /> Reabrir última rodada
      </button>}
      {game.players.length > 0 && <button disabled={disabled} className="quiet" onClick={() => setConfirm({
        title: 'Começar nova partida?', summary: 'Os pontos de todas as rodadas serão apagados.', label: 'Manter jogadores',
        revision, command: { type: 'reset', keepPlayers: true } })}><Flag /> Nova partida</button>}
    </section>}
    {view === 'standings' && <section>
      <h1>Placar da mesa</h1>
      {!standings.length ? <p>Adicione jogadores na aba Rodada.</p> : <>
        {!finished && <button disabled={disabled} onClick={() => {
          if (game.showLiveStandings) {
            void send({ type: 'live-standings', show: false }, revision)
          } else {
            setConfirm({
              title: 'Mostrar liderança?', label: 'Mostrar liderança', revision,
              summary: 'A classificação atual ficará visível no computador e nos celulares conectados.',
              command: { type: 'live-standings', show: true },
            })
          }
        }}>
          <Crown aria-hidden="true" /> {game.showLiveStandings ? 'Ocultar liderança' : 'Mostrar liderança'}
        </button>}
        {!finished && filled > 0 && !complete ? <p>Total parcial. Faltam pontos nesta rodada.</p>
          : showPositions && <p>O menor total fica em primeiro.</p>}
        <StandingsList className="list">
          {displayedStandings.map(p => <li key={p.id}>
            {showPositions && <strong>{p.position ? p.position + 'º' : '—'}</strong>}
            <span>
              <button type="button" disabled={disabled} className="player-name-button" aria-label={'Renomear ' + p.name}
                onClick={() => setRenaming({ player: p, revision })}>{p.name}</button>
              {p.withdrawn && <small>Desistiu</small>}
            </span>
            <strong>{p.total} pts</strong>
            {!allRoundsClosed && (p.withdrawn ?
              <button disabled={disabled} className="icon-button" aria-label={'Reativar ' + p.name} onClick={() =>
                void send({ type: 'withdraw', id: p.id, withdrawn: false }, revision)}><UserPlus /></button>
              : !finished && <button disabled={disabled} className="icon-button" aria-label={'Marcar desistência de ' + p.name}
                onClick={() => setConfirm({ revision, label: 'Confirmar desistência', title: 'Confirmar desistência de ' + p.name + '?',
                  command: { type: 'withdraw', id: p.id, withdrawn: true },
                  summary: activePlayers.length === 2 ? 'O outro jogador vencerá por desistência.' : 'Os pontos já lançados ficarão na tabela.' })}>
                <UserMinus />
              </button>)}
          </li>)}
        </StandingsList>
        {game.rounds.length > 0 && <details>
          <summary>Histórico de rodadas</summary>
          <div className="history">
            <table aria-label="Pontos por rodada encerrada">
              <thead><tr><th>Jogador</th>{game.rounds.map((_, i) => <th key={i}>R{i + 1}</th>)}</tr></thead>
              <tbody>{game.players.map(p => <tr key={p.id}><th scope="row">{p.name}</th>
                {game.rounds.map((r, i) => <td key={i}>{r.scores[p.id] ?? '—'}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </details>}
        <button disabled={disabled} onClick={() => void send({ type: 'chart', show: !showChart }, revision)}>
          <ChartNoAxesCombined /> {showChart ? 'Ocultar gráfico no PC' : 'Mostrar gráfico no PC'}
        </button>
      </>}
    </section>}
    {renaming && <PlayerDialog players={game.players} player={renaming.player}
      disabled={disabled || renaming.revision !== revision} onClose={() => setRenaming(undefined)}
      onSave={async name => {
        if (await send({ type: 'rename', id: renaming.player.id, name }, renaming.revision)) setRenaming(undefined)
      }}>
      {renaming.revision !== revision ? <p role="alert">O placar mudou. Confira a partida e tente novamente.</p> : warning}
    </PlayerDialog>}
    {confirm && <Modal title={confirm.title} onClose={() => setConfirm(undefined)}>
      <p>{confirm.summary}</p>
      <div className="dialog-actions">
        {confirm.revision !== revision ? <p role="alert">O placar mudou. Confira a partida e tente novamente.</p> : <>
          {warning}
          <button className="primary" disabled={disabled} onClick={() => void execute(confirm.command)}>{confirm.label}</button>
          {confirm.command.type === 'reset' && <button className="danger" disabled={disabled}
            onClick={() => void execute({ type: 'reset', keepPlayers: false })}>Apagar jogadores</button>}
        </>}
        <button disabled={sending} onClick={() => setConfirm(undefined)}>Cancelar</button>
      </div>
    </Modal>}
  </>
}

createRoot(document.getElementById('root')!).render(<main>
  {location.hash.length > 1 ? <Remote /> : <section><p>Abra “Conectar celular” no computador e leia o QR Code para começar.</p></section>}
</main>)
