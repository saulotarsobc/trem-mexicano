import { emptyGame, roundLimit, validScore, type Game } from '../renderer/src/game.ts'

export interface GameState {
  game: Game
  showChart: boolean
}

export type GameCommand =
  | { type: 'add'; name: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'score'; id: string; score: string }
  | { type: 'withdraw'; id: string; withdrawn: boolean }
  | { type: 'close' }
  | { type: 'reopen' }
  | { type: 'reset'; keepPlayers: boolean }
  | { type: 'chart'; show: boolean }
  | { type: 'live-standings'; show: boolean }

export function roundStatus(game: Game) {
  const activePlayers = game.players.filter(player => !player.withdrawn)
  const allRoundsClosed = game.rounds.length >= roundLimit
  const wonByWithdrawal = !allRoundsClosed && game.players.length > 1 && activePlayers.length === 1
  const finished = allRoundsClosed || wonByWithdrawal
  const roundNumber = Math.min(roundLimit, game.rounds.length + 1)
  const pendingPlayers = activePlayers.filter(player => !validScore(game.draft[player.id]))
  const filled = activePlayers.length - pendingPlayers.length
  const complete = !finished && activePlayers.length >= 2 && !pendingPlayers.length
  const canReopen = !wonByWithdrawal && game.rounds.length > 0 && !Object.values(game.draft).some(Boolean)
  return { activePlayers, allRoundsClosed, wonByWithdrawal, finished, roundNumber, pendingPlayers, filled, complete, canReopen }
}

function findPlayer(game: Game, id: string) {
  const player = game.players.find(player => player.id === id)
  if (typeof id !== 'string' || !id || !player) throw new Error('Jogador não encontrado nesta partida.')
  return player
}

export function playerNameError(players: Game['players'], value: string, exceptId?: string) {
  const name = typeof value === 'string' ? value.trim().normalize() : ''
  if (!name || name.length > 40 || /\p{Cc}/u.test(name)) {
    return 'Informe um nome de até 40 caracteres.'
  }
  const key = name.toLocaleLowerCase('pt-BR')
  if (players.some(p => p.id !== exceptId && p.name.normalize().toLocaleLowerCase('pt-BR') === key)) {
    return 'Já existe um jogador com esse nome.'
  }
}

export function applyCommand(state: GameState, command: GameCommand): GameState {
  // The command comes from the network. Only copy validated fields into the game.
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new Error('Comando inválido.')
  const { game } = state
  const status = roundStatus(game)
  switch (command.type) {
    case 'add':
    case 'rename': {
      if (command.type === 'add' && game.rounds.length) throw new Error('Adicione jogadores antes de fechar a primeira rodada.')
      const player = command.type === 'rename' ? findPlayer(game, command.id) : undefined
      const error = playerNameError(game.players, command.name, player?.id)
      if (error) throw new Error(error)
      const name = command.name.trim().normalize()
      const players = player
        ? game.players.map(p => p === player ? { ...p, name } : p)
        : [...game.players, { id: crypto.randomUUID(), name }]
      return { ...state, game: { ...game, players } }
    }
    case 'score': {
      if (status.finished) throw new Error('A partida já terminou.')
      const player = findPlayer(game, command.id)
      if (player.withdrawn) throw new Error('Reative o jogador antes de lançar pontos.')
      const { score } = command
      if (score !== '' && !validScore(score)) throw new Error('Informe um número inteiro de 0 a 1092.')
      const draft = { ...game.draft }
      if (score === '') delete draft[player.id]
      else draft[player.id] = score
      return { ...state, game: { ...game, draft } }
    }
    case 'withdraw': {
      const player = findPlayer(game, command.id)
      if (typeof command.withdrawn !== 'boolean') throw new Error('Opção de desistência inválida.')
      if (status.allRoundsClosed || (status.wonByWithdrawal && command.withdrawn)) {
        throw new Error('A partida já terminou.')
      }
      const players = game.players.map(p => p === player ? { ...p, withdrawn: command.withdrawn } : p)
      return { ...state, game: { ...game, players } }
    }
    case 'close': {
      if (status.finished) throw new Error('A partida já terminou.')
      if (status.activePlayers.length < 2) throw new Error('São necessários pelo menos dois jogadores ativos.')
      if (!status.complete) throw new Error('Lance os pontos de todos os jogadores ativos antes de fechar a rodada.')
      // Preserve points entered before a player withdrew, just as on the desktop.
      const scores = Object.fromEntries(Object.entries(game.draft)
        .filter(([, score]) => validScore(score))
        .map(([id, score]) => [id, Number(score)]))
      return { ...state, game: { ...game, rounds: [...game.rounds, { scores }], draft: {} } }
    }
    case 'reopen': {
      const last = game.rounds.at(-1)
      if (!last) throw new Error('Não há rodada fechada para reabrir.')
      if (status.wonByWithdrawal) throw new Error('A partida terminou por desistência.')
      if (!status.canReopen) throw new Error('Apague os pontos da rodada atual antes de reabrir a anterior.')
      const draft = Object.fromEntries(Object.entries(last.scores).map(([id, score]) => [id, String(score)]))
      return { ...state, game: { ...game, rounds: game.rounds.slice(0, -1), draft } }
    }
    case 'reset': {
      if (typeof command.keepPlayers !== 'boolean') throw new Error('Escolha se deseja manter os jogadores.')
      const players = command.keepPlayers ? game.players.map(({ id, name }) => ({ id, name })) : []
      return { game: { ...emptyGame, players, showLiveStandings: game.showLiveStandings }, showChart: false }
    }
    case 'chart':
      if (typeof command.show !== 'boolean') throw new Error('Opção de gráfico inválida.')
      if (!game.players.length) throw new Error('Adicione um jogador para mostrar o gráfico.')
      return { ...state, showChart: command.show }
    case 'live-standings':
      if (typeof command.show !== 'boolean') throw new Error('Opção de liderança inválida.')
      return { ...state, game: { ...game, showLiveStandings: command.show } }
    default:
      throw new Error('Comando inválido.')
  }
}
