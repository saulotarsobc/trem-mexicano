export interface Player {
  id: string
  name: string
  withdrawn?: boolean
}

export interface Round {
  scores: Record<string, number>
}

export interface Game {
  legacyOverflow?: { rounds: Round[]; draft: Record<string, string> }
  players: Player[]
  rounds: Round[]
  draft: Record<string, string>
  showLiveStandings: boolean
}

const storageKey = 'trem-mexicano:game:v1'
export const roundLimit = 13
export const emptyGame: Game = { players: [], rounds: [], draft: {}, showLiveStandings: true }

export function loadGame(): Game {
  try {
    const stored = localStorage.getItem(storageKey)
    if (!stored) return emptyGame
    const game: Game = JSON.parse(stored)
    game.showLiveStandings = game.showLiveStandings !== false
    if (game.rounds.length >= roundLimit && (game.rounds.length > roundLimit || Object.keys(game.draft).length)) {
      return {
        ...game,
        legacyOverflow: { rounds: game.rounds.slice(roundLimit), draft: game.draft },
        rounds: game.rounds.slice(0, roundLimit),
        draft: {},
      }
    }
    return game
  } catch {
    return emptyGame
  }
}

export function saveGame(game: Game) {
  localStorage.setItem(storageKey, JSON.stringify(game))
}

export function validScore(value: string | undefined): value is string {
  return typeof value === 'string' && /^\d+$/.test(value) && Number(value) <= 1092
}

export function getStandings(game: Game) {
  const standings = game.players.map(player => {
    const scores = game.rounds.map(round => round.scores[player.id])
    const draft = game.draft[player.id]
    if (validScore(draft)) scores.push(Number(draft))
    return {
      ...player,
      total: scores.reduce((sum, score) => sum + (score ?? 0), 0),
      zeroRounds: scores.filter(score => score === 0).length,
    }
  }).sort((a, b) => Number(Boolean(a.withdrawn)) - Number(Boolean(b.withdrawn)) ||
    a.total - b.total || b.zeroRounds - a.zeroRounds)

  let position = 1
  return standings.map((player, index) => {
    if (player.withdrawn) return { ...player, position: null }
    const previous = standings[index - 1]
    if (previous && (player.total !== previous.total || player.zeroRounds !== previous.zeroRounds)) {
      position = index + 1
    }
    return { ...player, position }
  })
}
