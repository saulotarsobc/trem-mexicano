import { useEffect, useRef, useState } from 'react'
import type { Player, Round } from './game'

const patterns = [[], [7, 4], [2, 4], [9, 3, 2, 3]]
const formatNumber = new Intl.NumberFormat('pt-BR')

export function ScoreChart({ players, colors, rounds, currentScores }: {
  players: Player[]
  colors: Map<string, string>
  rounds: Round[]
  currentScores?: Record<string, string>
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const plot = useRef<{ left: number; right: number; bottom: number; x: (index: number) => number } | null>(null)
  const [hoveredRound, setHoveredRound] = useState<number | null>(null)
  const roundCount = rounds.length + Number(Boolean(currentScores))
  const selectedRound = hoveredRound !== null && hoveredRound < roundCount ? hoveredRound : null
  const guideX = selectedRound === null ? undefined : plot.current?.x(selectedRound)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    const series = players.map(player => {
      const points: (number | undefined)[] = rounds.map(round => round.scores[player.id])
      if (currentScores) points.push(Number(currentScores[player.id]))
      return points
    })
    const max = Math.max(1, ...series.flat().map(points => points ?? 0))
    const magnitude = 10 ** Math.floor(Math.log10(max / 4))
    const step = Math.max(1, ([1, 2, 5, 10].find(value => value * magnitude >= max / 4) ?? 10) * magnitude)
    const topValue = Math.ceil(max / step) * step

    function draw(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) {
      const { width, height } = canvas.getBoundingClientRect()
      if (!width || !height) return
      const scale = window.devicePixelRatio
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      context.setTransform(scale, 0, 0, scale, 0, 0)
      const unit = parseFloat(getComputedStyle(canvas).fontSize) / 16
      context.font = `700 ${13 * unit}px "Nunito Variable", sans-serif`

      const top = 14 * unit
      const bottom = height - 30 * unit
      const left = Math.ceil(context.measureText(formatNumber.format(topValue)).width) + 14 * unit
      const right = width - 20 * unit
      const x = (index: number) => roundCount === 1
        ? (left + right) / 2
        : left + (right - left) * index / (roundCount - 1)
      const y = (points: number) => bottom - (bottom - top) * points / topValue
      plot.current = { left, right, bottom, x }

      context.textAlign = 'right'
      context.textBaseline = 'middle'
      for (let value = 0; value <= topValue; value += step) {
        context.strokeStyle = '#e3e7de'
        context.beginPath()
        context.moveTo(left, y(value))
        context.lineTo(right, y(value))
        context.stroke()
        context.fillStyle = '#536357'
        context.fillText(formatNumber.format(value), left - 8 * unit, y(value))
      }

      const labelInterval = Math.max(1, Math.ceil(roundCount / Math.max(1, Math.floor((right - left) / 54))))
      context.textAlign = 'center'
      for (let round = 0; round < roundCount; round += labelInterval) {
        context.fillText(`R${round + 1}`, x(round), bottom + 17 * unit)
      }

      for (const [index, points] of series.entries()) {
        const color = colors.get(players[index].id)!
        context.strokeStyle = color
        context.fillStyle = color
        context.lineWidth = 2.4 * unit
        context.setLineDash(patterns[index % patterns.length].map(length => length * unit))
        context.beginPath()
        for (const [round, score] of points.entries()) {
          if (score === undefined) continue
          if (round === 0 || points[round - 1] === undefined) context.moveTo(x(round), y(score))
          else context.lineTo(x(round), y(score))
        }
        context.stroke()
        context.setLineDash([])
        for (const [round, score] of points.entries()) {
          if (score === undefined) continue
          context.beginPath()
          context.arc(x(round), y(score), 3 * unit, 0, Math.PI * 2)
          context.fill()
        }
      }
    }

    draw(canvas, context)
    const observer = new ResizeObserver(() => {
      draw(canvas, context)
      setHoveredRound(null)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [players, colors, rounds, currentScores, roundCount])

  return (
    <section className="panel chart-panel" aria-labelledby="chart-heading">
      <h2 id="chart-heading">Pontos por rodada</h2>
      {players.length === 0 ? <p>Reative um jogador para ver o gráfico.</p> : roundCount > 0 ? (
        <>
          <ul className="chart-legend">
            {players.map(player => (
              <li key={player.id}><span style={{ backgroundColor: colors.get(player.id) }} />{player.name}</li>
            ))}
          </ul>
          <div className="chart-plot">
            <canvas className="score-chart" ref={canvasRef} role="img" aria-label="Comparação dos pontos de cada jogador por rodada. Os valores estão na tabela acima."
              onPointerMove={event => {
                const bounds = event.currentTarget.getBoundingClientRect()
                const area = plot.current
                if (!area || area.right <= area.left) return
                const x = event.clientX - bounds.left
                const y = event.clientY - bounds.top
                if (x < area.left - 8 || x > area.right + 8 || y > area.bottom + 24) {
                  setHoveredRound(null)
                  return
                }
                const fraction = Math.max(0, Math.min(1, (x - area.left) / (area.right - area.left)))
                setHoveredRound(Math.round(fraction * (roundCount - 1)))
              }}
              onPointerLeave={() => setHoveredRound(null)}
            />
            {selectedRound !== null && guideX !== undefined && plot.current && (
              <>
                <span className="chart-round-guide" aria-hidden="true" style={{ left: guideX, height: `calc(${plot.current.bottom}px - .875rem)` }} />
                <div className="chart-round-tooltip" role="tooltip" style={{ left: `clamp(.5rem, ${guideX + 12}px, 100% - 14.25rem)` }}>
                  <strong>Rodada {selectedRound + 1}</strong>
                  <dl>
                    {players.map(player => {
                      const score = selectedRound < rounds.length
                        ? rounds[selectedRound].scores[player.id]
                        : currentScores?.[player.id]
                      return (
                        <div key={player.id}>
                          <dt><span className="chart-player-color" style={{ backgroundColor: colors.get(player.id) }} aria-hidden="true" />{player.name}</dt>
                          <dd>{score === undefined ? 'Sem lançamento' : formatNumber.format(Number(score))}</dd>
                        </div>
                      )
                    })}
                  </dl>
                </div>
              </>
            )}
          </div>
        </>
      ) : <p>Preencha os pontos de todos os jogadores para ver a primeira rodada no gráfico.</p>}
    </section>
  )
}
