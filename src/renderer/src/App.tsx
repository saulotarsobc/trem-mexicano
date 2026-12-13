import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, ChartNoAxesCombined, Check, CircleHelp, CircleSlash, Crown, Flag, Info, Maximize, Minimize, Plus, RotateCcw, Smartphone, Trophy, UserMinus, UserPlus, Users } from 'lucide-react'
import { CameraDialog } from './CameraDialog'
import { applyCommand, roundStatus, type GameCommand, type GameState } from '../../shared/remote'
import type { Snapshot } from '../../shared/phone'
import { PhoneDialog } from './PhoneDialog'
import { PlayerDialog } from './PlayerDialog'
import { Modal } from './Modal'
import { ScoreChart } from './ScoreChart'
import { Dominoes, Poster, RoundTrack, WinnerCup, playerColor } from './TableArt'
import { getStandings, loadGame, roundLimit, saveGame, validScore, type Player } from './game'

const playerList = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

function FullScreenButton() {
  const [active, setActive] = useState(true)
  useEffect(() => window.appDisplay?.onFullScreenChange(setActive), [])
  if (!window.appDisplay) return null
  const label = active ? 'Sair da tela cheia' : 'Tela cheia'
  return (
    <button className="button help-button" aria-label={label} aria-keyshortcuts="F11"
      title={`${label} (F11)`} onClick={() => window.appDisplay.toggleFullScreen()}>
      {active ? <Minimize size={20} /> : <Maximize size={20} />}
    </button>
  )
}

export function App() {
  const [state, setState] = useState<Snapshot>(() => ({ game: loadGame(), showChart: false, revision: crypto.randomUUID() }))
  const { game, showChart } = state
  const latest = useRef(state)
  const [playerEditor, setPlayerEditor] = useState<'add' | Player>()
  const [resetting, setResetting] = useState(false)
  const [confirmingLeadership, setConfirmingLeadership] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [phone, setPhone] = useState<'off' | 'waiting' | 'active' | 'settings'>('off')
  const [cameraPlayer, setCameraPlayer] = useState<Player>()
  const [withdrawalPlayer, setWithdrawalPlayer] = useState<Player>()
  const [saved, setSaved] = useState('')
  const [storageError, setStorageError] = useState(false)

  const standings = getStandings(game)
  const standingsByPlayer = new Map(standings.map(player => [player.id, player]))
  const { activePlayers, allRoundsClosed, wonByWithdrawal, finished, roundNumber, pendingPlayers,
    filled, complete, canReopen } = roundStatus(game)
  const colors = new Map(game.players.map((player, index) => [player.id, playerColor(index)]))
  const displayedPlayers = [...activePlayers, ...game.players.filter(player => player.withdrawn)]
  const partial = filled > 0 && !complete
  const leaders = standings.filter(player => player.position === 1)
  const [first, second] = standings.filter(player => !player.withdrawn)
  const margin = second ? second.total - first.total : 0
  let leadDetail = ''
  if (second) {
    if (margin) leadDetail = ` · ${margin} pts à frente de ${second.name}`
    else if (leaders.length > 1) leadDetail = ' · empate'
    else leadDetail = ` · desempate por rodadas zeradas (${first.zeroRounds} a ${second.zeroRounds})`
  }
  const comparable = wonByWithdrawal || (Boolean(first) && (game.rounds.length > 0 || complete) && !partial)
  const showPositions = finished || game.showLiveStandings
  const showLeader = showPositions && comparable
  const hasScores = game.rounds.length > 0 || filled > 0
  const invalid = activePlayers.some(player => game.draft[player.id] && !validScore(game.draft[player.id]))
  const finalRoundInProgress = !finished && roundNumber === roundLimit
  const finalRoundStatus = complete
    ? 'Todos os pontos da última rodada foram lançados. Encerre a partida para ver o resultado.'
    : `Para encerrar, lance os pontos de ${playerList.format(pendingPlayers.map(player => player.name))} na rodada ${roundLimit}.`

  useEffect(() => {
    try {
      saveGame(game)
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }, [game])

  // Serialize PC edits and phone commands even when two messages arrive before React renders.
  function commit(next: GameState, message = '') {
    latest.current = { ...next, revision: crypto.randomUUID() }
    setState(latest.current)
    setSaved(message)
    return latest.current
  }

  function run(command: GameCommand) {
    const previous = latest.current
    const message = command.type === 'close' ? `Rodada ${previous.game.rounds.length + 1} registrada.`
      : command.type === 'reopen' ? `Rodada ${previous.game.rounds.length} reaberta.` : ''
    return commit(applyCommand(previous, command), message)
  }

  useLayoutEffect(() => window.phone?.onGame(request => {
    setPhone(mode => mode === 'waiting' ? 'active' : mode)
    const state = latest.current
    if (!request) return { state }
    if (request.revision !== state.revision) {
      return { state, error: 'O placar mudou. Confira os dados da rodada antes de confirmar de novo.' }
    }
    if (playerEditor || resetting || withdrawalPlayer || cameraPlayer || confirmingLeadership) {
      return { state, error: 'Há uma edição aberta no computador. Termine a edição antes de continuar.' }
    }
    try {
      const updated = run(request.command)
      if (request.command.type === 'chart') {
        requestAnimationFrame(() => {
          if (updated.showChart) document.getElementById('chart-heading')?.scrollIntoView({ block: 'start' })
          else window.scrollTo(0, 0)
        })
      }
      return { state: updated }
    } catch (error) {
      return { state, error: error instanceof Error ? error.message : 'Comando inválido.' }
    }
  }))

  function updateScore(id: string, score: string) {
    // The PC input keeps partial or invalid text visible until it is corrected.
    const { game, showChart } = latest.current
    commit({ showChart, game: { ...game, draft: { ...game.draft, [id]: score } } })
  }

  function startNewGame(keepPlayers: boolean) {
    run({ type: 'reset', keepPlayers })
    setResetting(false)
  }

  const hasPlayers = game.players.length > 0
  const addButton = (
    <button className="button button-primary" onClick={() => setPlayerEditor('add')}>
      <Plus size={20} strokeWidth={3} /> Adicionar jogador
    </button>
  )
  const roundLabel = <>Rodada {roundNumber} <small>de {roundLimit}</small></>

  return (
    <main className="page">
      {!hasPlayers ? <Poster /> : (
        <section className="match-board" aria-label="Situação da partida">
          <div className="board-lead">
            {finished ? <WinnerCup /> :
              <span className="engine" aria-label={`Duplo ${roundLimit - roundNumber}`}><i>{roundLimit - roundNumber}</i><i>{roundLimit - roundNumber}</i></span>}
            <div>
              <span className="board-label">
                {wonByWithdrawal ? 'Vitória por desistência' : finished ? leaders.length > 1 ? 'Empate na partida' : 'Vitória na partida'
                  : showLeader ? <>{roundLabel} · {leaders.length > 1 ? 'Liderança compartilhada' : 'Na liderança'}</> : 'Trem Mexicano'}
              </span>
              <h2>{showLeader ? playerList.format(leaders.map(player => player.name)) : roundLabel}</h2>
              <p>{wonByWithdrawal ? 'Único jogador ativo' : showLeader
                ? `${first.total} pts no total${leadDetail}`
                : `${activePlayers.length} ${activePlayers.length === 1 ? 'jogador ativo' : 'jogadores ativos'}`}</p>
            </div>
          </div>
          <div className="board-round">
            <RoundTrack round={roundNumber} />
            <span>{finished ? `Rodada ${roundNumber} de ${roundLimit} · Partida encerrada` : `${filled} de ${activePlayers.length} com pontos lançados`}</span>
          </div>
        </section>
      )}

      {storageError && <p className="storage-error" role="alert">Não foi possível salvar a partida neste computador.</p>}

      <div className="panel">
        <header className="page-heading">
          <h1><Trophy aria-hidden="true" /> Placar da mesa</h1>
          <div className="heading-actions">
            {window.phone && <button className="button button-outline" aria-pressed={phone !== 'off'}
              onClick={() => setPhone(phone === 'off' ? 'waiting' : 'settings')}>
              <Smartphone /> {phone === 'off' ? 'Conectar celular' : 'Celular ativo'}
            </button>}
            {hasPlayers && (
              <>
                {!finished && <button className="button button-outline" onClick={() => {
                  if (game.showLiveStandings) run({ type: 'live-standings', show: false })
                  else setConfirmingLeadership(true)
                }}>
                  <Crown size={18} aria-hidden="true" /> {game.showLiveStandings ? 'Ocultar liderança' : 'Mostrar liderança'}
                </button>}
                <button className="button button-outline" aria-pressed={showChart} onClick={() => run({ type: 'chart', show: !showChart })}>
                  <ChartNoAxesCombined size={18} /> {showChart ? 'Ocultar gráfico' : 'Mostrar gráfico'}
                </button>
                <button className="button button-outline" onClick={() => setResetting(true)}><Flag size={17} /> Nova partida</button>
                {game.rounds.length === 0 && addButton}
              </>
            )}
            <button className="button help-button" aria-label="Como usar" title="Como usar" onClick={() => setShowHelp(true)}>
              <CircleHelp size={20} />{!hasPlayers && 'Como usar'}
            </button>
            <FullScreenButton />
          </div>
        </header>
        {!hasPlayers ? (
          <div className="empty-table">
            <Dominoes />
            <h2>Quem vai jogar?</h2>
            <p>Adicione pelo menos dois jogadores para começar.</p>
            {addButton}
          </div>
        ) : (
          <>
            <div className="table-scroll" role="region" aria-label="Tabela do placar" tabIndex={0}>
              <table className={game.rounds.length >= 8 ? 'compact' : undefined} aria-label="Pontos por jogador e rodada">
                <thead>
                  <tr>
                    <th scope="col" className="player-column">Jogador</th>
                    <th scope="col" className="total-column">Total</th>
                    {showPositions && <th scope="col" className="rank-column">Posição</th>}
                    {game.rounds.map((_, index) => (
                      <th scope="col" className="past-round" key={index} aria-label={`Rodada ${index + 1}`}>
                        R<span>odada </span>{index + 1}
                      </th>
                    ))}
                    {!allRoundsClosed && <th scope="col" className="current-column">Rodada {roundNumber}<small>{wonByWithdrawal ? 'Interrompida' : 'Em andamento'}</small></th>}
                  </tr>
                </thead>
                <tbody>
                  {displayedPlayers.map(player => {
                    const score = game.draft[player.id] ?? ''
                    const standing = standingsByPlayer.get(player.id)!
                    const position = comparable ? standing.position : null
                    const isZero = validScore(score) && Number(score) === 0
                    const withdrawalLabel = player.withdrawn ? `Reativar ${player.name}` : `Marcar desistência de ${player.name}`
                    return (
                      <tr key={player.id} className={player.withdrawn ? 'withdrawn-row' : undefined}>
                        <th scope="row" className="player-column">
                          <div className="player-name">
                            <span className="avatar" style={{ color: colors.get(player.id) }} aria-hidden="true">{Array.from(player.name)[0]}</span>
                            <span>
                              <button type="button" className="player-name-button" aria-label={`Renomear ${player.name}`}
                                title={`Renomear ${player.name}`} onClick={() => setPlayerEditor(player)}>{player.name}</button>
                              {player.withdrawn && <small className="withdrawn-label">Desistiu</small>}
                            </span>
                          </div>
                        </th>
                        <td className="total-column">{hasScores || validScore(score) ? standing.total : '—'}</td>
                        {showPositions && <td>{position === 1 ? <span className="leader"><Crown size={16} /> 1º</span> : position ? `${position}º` : '—'}</td>}
                        {game.rounds.map((round, index) => {
                          const points = round.scores[player.id]
                          return <td className="past-round" key={index}>{points === 0 ? <span className="zero-score">0</span> : points ?? '—'}</td>
                        })}
                        {!allRoundsClosed && <td className="current-column">
                          <div className="score-entry">
                            {player.withdrawn || finished ? (
                              validScore(score) && <span className={isZero ? 'zero-score' : undefined}>{Number(score)}</span>
                            ) : <>
                              <input className={isZero ? 'score-input zero-score' : 'score-input'} aria-label={`Pontos de ${player.name}`} aria-invalid={score !== '' && !validScore(score)} inputMode="numeric" placeholder="—" value={score} onChange={event => updateScore(player.id, event.target.value)} />
                              <button type="button" className="icon-button" aria-label={`Zerar rodada para ${player.name}`} title={`Zerar rodada para ${player.name}`} onClick={() => updateScore(player.id, '0')}><CircleSlash size={17} /></button>
                              <button className="icon-button" aria-label={`Usar câmera para ${player.name}`} title={`Usar câmera para ${player.name}`} onClick={() => setCameraPlayer(player)}><Camera size={17} /></button>
                            </>}
                            {(!finished || player.withdrawn) && <button type="button" className="icon-button withdrawal-button" aria-label={withdrawalLabel} title={withdrawalLabel} onClick={() => {
                              if (player.withdrawn) run({ type: 'withdraw', id: player.id, withdrawn: false })
                              else setWithdrawalPlayer(player)
                            }}>{player.withdrawn ? <UserPlus size={17} /> : <UserMinus size={17} />}</button>}
                          </div>
                        </td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="panel-footer">
              <p className={invalid ? 'field-error' : 'progress-text'} role="status" id="round-status">
                <Info size={17} /> {wonByWithdrawal ? 'Partida encerrada por desistência.' : finished ? 'Resultado final das 13 rodadas.' : invalid ? 'Informe um número inteiro de 0 a 1092.'
                  : finalRoundInProgress ? finalRoundStatus
                  : partial ? 'Total parcial. Faltam pontos nesta rodada.'
                  : saved || (activePlayers.length === 0 ? 'Reative um jogador para continuar.' : game.players.length < 2 ? 'Adicione mais um jogador.' : 'Menor total em primeiro. Mais rodadas zeradas no desempate.')}
              </p>
              <div className="heading-actions">
                {canReopen && <button className="button button-outline" onClick={() => run({ type: 'reopen' })}><RotateCcw size={15} /> Reabrir última rodada</button>}
                {!finished && <button className="button button-primary" aria-describedby="round-status" disabled={!complete} onClick={() => run({ type: 'close' })}><Check size={16} /> {finalRoundInProgress ? 'Encerrar partida' : 'Fechar rodada'}</button>}
              </div>
            </div>
          </>
        )}
      </div>
      {showChart && <ScoreChart players={activePlayers} colors={colors} rounds={game.rounds} currentScores={complete ? game.draft : undefined} />}

      {showHelp && (
        <Modal title="Como usar o placar" onClose={() => setShowHelp(false)}>
          <ul className="help-list">
            <li><Users />Adicione todos os jogadores antes de fechar a primeira rodada.</li>
            <li><Camera />Digite a soma das bolinhas das peças restantes ou use a câmera para contar. Quem ficou sem peças marca zero.</li>
            <li><Smartphone />Use Conectar celular para controlar a partida pelo QR Code. Em Celular ativo, encerre a conexão quando terminar.</li>
            <li><Check />Feche a rodada depois de registrar os pontos de todos. Você pode reabri-la antes de lançar os próximos pontos.</li>
            <li><Trophy />Depois de {roundLimit} rodadas, vence quem tiver o menor total. Em caso de empate, leva vantagem quem zerou mais rodadas.</li>
          </ul>
        </Modal>
      )}

      {withdrawalPlayer && (
        <Modal title={`Confirmar desistência de ${withdrawalPlayer.name}?`} onClose={() => setWithdrawalPlayer(undefined)}>
          <p className="camera-help">
            Os pontos já lançados ficam na tabela e {withdrawalPlayer.name} sai do ranking.
            {activePlayers.length === 2 && ' A partida será encerrada e o outro jogador vencerá por desistência.'}
          </p>
          <div className="dialog-actions">
            <button type="button" className="button button-outline" autoFocus onClick={() => setWithdrawalPlayer(undefined)}>Cancelar</button>
            <button type="button" className="button button-primary" onClick={() => {
              run({ type: 'withdraw', id: withdrawalPlayer.id, withdrawn: true })
              setWithdrawalPlayer(undefined)
            }}>Confirmar desistência</button>
          </div>
        </Modal>
      )}

      {confirmingLeadership && (
        <Modal title="Mostrar liderança?" onClose={() => setConfirmingLeadership(false)}>
          <p className="camera-help">A classificação atual ficará visível no computador e nos celulares conectados.</p>
          <div className="dialog-actions">
            <button type="button" className="button button-outline" autoFocus onClick={() => setConfirmingLeadership(false)}>Cancelar</button>
            <button type="button" className="button button-primary" onClick={() => {
              run({ type: 'live-standings', show: true })
              setConfirmingLeadership(false)
            }}>Mostrar liderança</button>
          </div>
        </Modal>
      )}

      {resetting && (
        <Modal title="Começar nova partida?" onClose={() => setResetting(false)}>
          <p className="camera-help">Os pontos desta partida serão apagados. Você quer manter os jogadores cadastrados?</p>
          <div className="dialog-actions">
            <button className="button button-outline" onClick={() => setResetting(false)}>Cancelar</button>
            <button className="button button-outline" onClick={() => startNewGame(false)}>Apagar jogadores</button>
            <button className="button button-primary" onClick={() => startNewGame(true)}>Manter jogadores</button>
          </div>
        </Modal>
      )}

      {playerEditor && <PlayerDialog players={game.players} player={playerEditor === 'add' ? undefined : playerEditor}
        onClose={() => setPlayerEditor(undefined)} onSave={name => {
          run(playerEditor === 'add' ? { type: 'add', name } : { type: 'rename', id: playerEditor.id, name })
          setPlayerEditor(undefined)
        }} />}

      {phone !== 'off' && <PhoneDialog mode={phone} onClose={() => setPhone(phone === 'settings' ? 'active' : 'off')}
        onStop={() => setPhone('off')} onSwitch={() => setPhone('waiting')} />}
      {cameraPlayer && (
        <CameraDialog
          playerName={cameraPlayer.name}
          onClose={() => setCameraPlayer(undefined)}
          onSave={score => {
            updateScore(cameraPlayer.id, score)
            setCameraPlayer(undefined)
          }}
        />
      )}
    </main>
  )
}
