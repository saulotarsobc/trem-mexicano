import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyGame, getStandings, roundLimit } from '../src/renderer/src/game.ts'
import { applyCommand, roundStatus } from '../src/shared/remote.ts'

const initial = { game: emptyGame, showChart: false }
const add = name => ({ type: 'add', name })
const rename = (id, name) => ({ type: 'rename', id, name })
const score = (id, score) => ({ type: 'score', id, score })
const withdraw = (id, withdrawn = true) => ({ type: 'withdraw', id, withdrawn })
const close = { type: 'close' }
const reopen = { type: 'reopen' }
const chart = { type: 'chart', show: true }
const run = (state, ...commands) => commands.reduce(applyCommand, state)

const table = run(initial, add(' Ana '), add('João'))
const [a, b] = table.game.players.map(player => player.id)
const complete = run(table, score(a, '0'), score(b, '1092'))

test('validates names and creates unique IDs on the host', () => {
  assert.deepEqual(table.game.players.map(p => p.name), ['Ana', 'João'])
  assert.ok(a && b && a !== b)
  assert.deepEqual(initial.game.players, [])
  for (const name of [' ', null, {}, 'A\nB', 'a'.repeat(41), '  ANA ', 'JOA\u0303O']) {
    assert.throws(() => applyCommand(table, add(name)), /nome/)
  }
  assert.throws(() => applyCommand(run(complete, close), add('Eva')), /primeira rodada/)
})

test('renames a player without changing scores, order, or withdrawal status', () => {
  const before = run(complete, close, score(a, '12'), withdraw(a), chart)
  const after = run(before, rename(a, '  Jose\u0301  '))
  assert.deepEqual(after, {
    ...before,
    game: { ...before.game, players: [{ id: a, name: 'José', withdrawn: true }, { id: b, name: 'João' }] },
  })
  assert.equal(before.game.players[0].name, 'Ana')
  assert.equal(getStandings(after.game).find(p => p.id === a).total, 12)
})

test('validates renames against other players and allows capitalization changes', () => {
  assert.equal(run(table, rename(a, 'ANA')).game.players[0].name, 'ANA')
  for (const name of [' ', null, {}, 'A\nB', 'a'.repeat(41), '  JOA\u0303O ']) {
    assert.throws(() => applyCommand(table, rename(a, name)), /nome/)
  }
  assert.throws(() => applyCommand(table, rename('missing', 'Eva')), /encontrado/)
})

test('rejects malformed commands, unknown IDs, non-string scores and invalid flags', () => {
  for (const command of [
    null, false, [], {}, { type: 'other' }, score('__proto__', '1'), withdraw('missing'),
    score([a], '1'), withdraw(a, 'false'), { type: 'chart', show: 1 }, { type: 'live-standings', show: 'false' }, { type: 'reset' },
  ]) {
    assert.throws(() => applyCommand(table, command), Error)
  }
  for (const value of [null, 0, [7], '1.5', '1e2', '-1', '1093', ' ']) {
    assert.throws(() => applyCommand(table, score(a, value)), /0 a 1092/)
  }
  assert.deepEqual(table.game.draft, {})
})

test('requires all active scores and preserves zero when reopening', () => {
  assert.throws(() => applyCommand(initial, close), /dois jogadores/)
  assert.throws(() => applyCommand(table, reopen), /rodada fechada/)
  assert.throws(() => run(complete, score(b, ''), close), /todos/)
  const closed = run(complete, close)
  assert.deepEqual(closed.game.rounds, [{ scores: { [a]: 0, [b]: 1092 } }])
  assert.deepEqual(closed.game.draft, {})
  assert.deepEqual(run(closed, reopen), complete)
  assert.throws(() => run(closed, score(a, '0'), reopen), /Apague/)
  assert.deepEqual(run(closed, score(a, '0'), score(a, ''), reopen), complete)
})

test('keeps past scores on withdrawal and allows reactivation after a forfeit', () => {
  const three = run(complete, add('Eva'))
  const c = three.game.players[2].id
  const withdrawn = run(three, withdraw(b))
  assert.throws(() => applyCommand(withdrawn, score(b, '12')), /Reative/)
  const closed = run(withdrawn, score(c, '3'), close)
  assert.equal(closed.game.rounds[0].scores[b], 1092)
  const finished = run(closed, withdraw(c))
  assert.equal(roundStatus(finished.game).wonByWithdrawal, true)
  assert.equal(getStandings(finished.game)[0].id, a)
  for (const command of [score(a, '4'), withdraw(a), close, reopen]) {
    assert.throws(() => applyCommand(finished, command), /terminou/)
  }
  assert.deepEqual(run(finished, withdraw(c, false), reopen).game.draft, { [a]: '0', [b]: '1092', [c]: '3' })
})

test('limits play to 13 rounds and allows correcting the last one', () => {
  let state = table
  for (let i = 0; i < roundLimit; i++) state = run(state, score(a, '10'), score(b, '5'), close)
  assert.equal(roundStatus(state.game).allRoundsClosed, true)
  for (const command of [score(a, '0'), withdraw(a), close]) {
    assert.throws(() => applyCommand(state, command), /terminou/)
  }
  const corrected = run(state, reopen, score(a, '7'), close)
  assert.equal(corrected.game.rounds.length, roundLimit)
  assert.equal(corrected.game.rounds.at(-1).scores[a], 7)
  assert.equal(state.game.rounds.at(-1).scores[a], 10)
})

test('resets the chart and withdrawals, optionally keeping the roster', () => {
  const state = run(complete, close, withdraw(a), chart)
  assert.equal(state.showChart, true)
  assert.deepEqual(applyCommand(state, { type: 'reset', keepPlayers: true }), table)
  assert.deepEqual(applyCommand(state, { type: 'reset', keepPlayers: false }), initial)
})

test('keeps the live standings preference across scoring and new games', () => {
  const hidden = run(complete, { type: 'live-standings', show: false })
  assert.equal(hidden.game.showLiveStandings, false)
  assert.deepEqual(getStandings(hidden.game), getStandings(complete.game))
  const updated = run(hidden, score(a, '5'), close, reopen)
  assert.equal(updated.game.showLiveStandings, false)
  for (const keepPlayers of [true, false]) {
    const reset = run(updated, { type: 'reset', keepPlayers })
    assert.equal(reset.game.showLiveStandings, false)
  }
  assert.equal(run(updated, { type: 'live-standings', show: true }).game.showLiveStandings, true)
})
