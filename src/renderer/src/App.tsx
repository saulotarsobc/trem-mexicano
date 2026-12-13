import { useEffect, useState, type FormEvent } from 'react'
import { Camera, ChartNoAxesCombined, Check, CircleHelp, CircleSlash, Crown, Flag, Info, Maximize, Minimize, Plus, RotateCcw, Trophy, UserMinus, UserPlus, Users } from 'lucide-react'
import { CameraDialog } from './CameraDialog'
import { Modal } from './Modal'
import { ScoreChart } from './ScoreChart'
import { Dominoes, Poster, RoundTrack, WinnerCup, playerColor } from './TableArt'
import { emptyGame, getStandings, loadGame, roundLimit, saveGame, validScore, type Player } from './game'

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
  const [game, setGame] = useState(loadGame)
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [showChart, setShowChart] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [name, setName] = useState('')
  const [cameraPlayer, setCameraPlayer] = useState<Player>()
  const [withdrawalPlayer, setWithdrawalPlayer] = useState<Player>()
  const [saved, setSaved] = useState('')
  const [storageError, setStorageError] = useState(false)

  const standings = getStandings(game)
  const standingsByPlayer = new Map(standings.map(player => [player.id, player]))
  const activePlayers = game.players.filter(player => !player.withdrawn)
  const colors = new Map(game.players.map((player, index) => [player.id, playerColor(index)]))
  const displayedPlayers = [...activePlayers, ...game.players.filter(player => player.withdrawn)]
  const allRoundsClosed = game.rounds.length >= roundLimit
  const wonByWithdrawal = !allRoundsClosed && game.players.length > 1 && activePlayers.length === 1
  const finished = allRoundsClosed || wonByWithdrawal
  const roundNumber = Math.min(roundLimit, game.rounds.length + 1)
  const pendingPlayers = activePlayers.filter(player => !validScore(game.draft[player.id]))
  const filled = activePlayers.length - pendingPlayers.length
  const complete = !finished && game.players.length >= 2 && filled > 0 && filled === activePlayers.length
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
  const hasScores = game.rounds.length > 0 || filled > 0
  const invalid = activePlayers.some(player => game.draft[player.id] && !validScore(game.draft[player.id]))
  const finalRoundInProgress = !finished && roundNumber === roundLimit
  const finalRoundStatus = complete
    ? 'Todos os pontos da última rodada foram lançados. Encerre a partida para ver o resultado.'
    : `Para encerrar, lance os pontos de ${playerList.format(pendingPlayers.map(player => player.name))} na rodada ${roundLimit}.`
  const canReopen = !wonByWithdrawal && game.rounds.length > 0 && !Object.values(game.draft).some(Boolean)
  const duplicate = game.players.some(player => player.name.toLocaleLowerCase('pt-BR') === name.trim().toLocaleLowerCase('pt-BR'))

  useEffect(() => {
    try {
      saveGame(game)
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }, [game])

  function addPlayer(event: FormEvent) {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName || duplicate) return
    setGame(current => ({
      ...current,
      players: [...current.players, { id: crypto.randomUUID(), name: cleanName }],
    }))
    setAdding(false)
  }

  function updateScore(id: string, score: string) {
    setSaved('')
    setGame(current => ({ ...current, draft: { ...current.draft, [id]: score } }))
  }

  function toggleWithdrawal(id: string) {
    setGame(current => ({
      ...current,
      players: current.players.map(player => player.id === id ? { ...player, withdrawn: !player.withdrawn } : player),
    }))
    setSaved('')
  }

  function closeRound() {
    if (!complete || finished) return
    setGame(current => current.rounds.length >= roundLimit ? current : ({
      ...current,
      rounds: [...current.rounds, {
        scores: Object.fromEntries(Object.entries(current.draft)
          .filter(([, score]) => validScore(score))
          .map(([id, score]) => [id, Number(score)])),
      }],
      draft: {},
    }))
    setSaved(`Rodada ${roundNumber} registrada.`)
  }

  function reopenRound() {
    setGame(current => {
      const lastRound = current.rounds.at(-1)
      if (!lastRound || Object.values(current.draft).some(Boolean)) return current
      return {
        ...current,
        rounds: current.rounds.slice(0, -1),
        draft: Object.fromEntries(Object.entries(lastRound.scores).map(([id, points]) => [id, String(points)])),
      }
    })
    setSaved(`Rodada ${game.rounds.length} reaberta.`)
  }

  function startNewGame(keepPlayers: boolean) {
    setGame(current => keepPlayers ? {
      ...emptyGame,
      players: current.players.map(({ id, name }) => ({ id, name })),
    } : emptyGame)
    setSaved('')
    setShowChart(false)
    setResetting(false)
  }

  const hasPlayers = game.players.length > 0
  const addButton = (
    <button className="button button-primary" onClick={() => {
      setName('')
      setAdding(true)
    }}><Plus size={20} strokeWidth={3} /> Adicionar jogador</button>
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
                  : comparable ? <>{roundLabel} · {leaders.length > 1 ? 'Liderança compartilhada' : 'Na liderança'}</> : 'Trem Mexicano'}
              </span>
              <h2>{comparable ? playerList.format(leaders.map(player => player.name)) : roundLabel}</h2>
              <p>{wonByWithdrawal ? 'Único jogador ativo' : comparable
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
            {hasPlayers && (
              <>
                <button className="button button-outline" aria-pressed={showChart} onClick={() => setShowChart(value => !value)}>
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
                    <th scope="col" className="rank-column">Posição</th>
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
                            <span>{player.name}{player.withdrawn && <small className="withdrawn-label">Desistiu</small>}</span>
                          </div>
                        </th>
                        <td className="total-column">{hasScores || validScore(score) ? standing.total : '—'}</td>
                        <td>{position === 1 ? <span className="leader"><Crown size={16} /> 1º</span> : position ? `${position}º` : '—'}</td>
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
                              if (player.withdrawn) toggleWithdrawal(player.id)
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
                {canReopen && <button className="button button-outline" onClick={reopenRound}><RotateCcw size={15} /> Reabrir última rodada</button>}
                {!finished && <button className="button button-primary" aria-describedby="round-status" disabled={!complete} onClick={closeRound}><Check size={16} /> {finalRoundInProgress ? 'Encerrar partida' : 'Fechar rodada'}</button>}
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
              toggleWithdrawal(withdrawalPlayer.id)
              setWithdrawalPlayer(undefined)
            }}>Confirmar desistência</button>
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

      {adding && (
        <Modal title="Adicionar jogador" onClose={() => setAdding(false)}>
          <form onSubmit={addPlayer} className="player-form">
            <label htmlFor="player-name">Nome do jogador</label>
            <input id="player-name" autoFocus value={name} maxLength={40} onChange={event => setName(event.target.value)} placeholder="Ex.: Marina" />
            {duplicate && <p className="field-error">Já existe um jogador com esse nome.</p>}
            <div className="dialog-actions">
              <button type="button" className="button button-outline" onClick={() => setAdding(false)}>Cancelar</button>
              <button className="button button-primary" disabled={!name.trim() || duplicate}>Adicionar</button>
            </div>
          </form>
        </Modal>
      )}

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
