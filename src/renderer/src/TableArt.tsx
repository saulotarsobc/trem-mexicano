import { TrainFront, Trophy } from 'lucide-react'
import { roundLimit } from './game'

const palette = ['#007966', '#c4492d', '#4262b4', '#a13776', '#8051ae', '#007691', '#956100', '#556e28']

export function playerColor(index: number) {
  return palette[index % palette.length]
}

export function Poster() {
  return (
    <div className="poster">
      <div className="wordmark" role="img" aria-label="Trem Mexicano">
        <span>Trem</span>
        Mexicano
        <svg viewBox="0 0 240 18" aria-hidden="true" fill="currentColor">
          <path d="M0 9 99 7v4zM240 9 141 7v4zM120 0l9 9-9 9-9-9zM105 5l4 4-4 4-4-4zM135 5l4 4-4 4-4-4z" />
        </svg>
      </div>
    </div>
  )
}

export function RoundTrack({ round }: { round: number }) {
  return (
    <div className="rail" aria-hidden="true">
      {Array.from({ length: roundLimit }, (_, i) => <i key={i} className={i < round ? 'passed' : ''} />)}
      <span style={{ left: `${(round - 1) / (roundLimit - 1) * 100}%` }}><TrainFront size={17} /></span>
    </div>
  )
}

export function WinnerCup() {
  return (
    <div className="winner-cup" aria-hidden="true">
      <Trophy size={60} />
      {Array.from({ length: 14 }, (_, index) => (
        <i key={index} style={{ rotate: `${360 * index / 14}deg` }} />
      ))}
    </div>
  )
}

export function Dominoes() {
  return (
    <svg className="dominoes" viewBox="0 0 240 128" aria-hidden="true">
      <ellipse cx="120" cy="115" rx="66" ry="7" fill="#efe6d3" />
      <g fill="#ffb31b">
        <path d="M51 19q1 14 13 15-12 1-13 15-1-14-13-15 12-1 13-15M189 68q1 12 12 13-11 1-12 13-1-12-12-13 11-1 12-13M129 1q1 9 9 10-8 1-9 10-1-9-9-10 8-1 9-10" />
        <circle cx="46" cy="93" r="3" />
        <circle cx="212" cy="56" r="3" />
      </g>
      <g fill="none" strokeWidth="5" strokeLinecap="round">
        <path stroke="#ed6842" d="m31 63 13 5m146-40-8 11" />
        <path stroke="#159581" d="m82 15-4-8m121 93 5 3M197 48l8-5" />
      </g>
      <g transform="translate(88 71) rotate(-23)">
        <rect x="-23" y="-44" width="46" height="92" rx="8" fill="#083d3d" />
        <rect x="-23" y="-49" width="46" height="91" rx="8" fill="#07786e" stroke="#083d3d" strokeWidth="2.5" />
        <path d="M-18-4h36" stroke="#093e40" strokeWidth="2" />
        <g fill="#fff5d8">
          <circle cx="-10" cy="-36" r="4" /><circle cy="-26" r="4" /><circle cx="10" cy="-16" r="4" />
          <circle cx="-10" cy="9" r="4" /><circle cx="10" cy="9" r="4" /><circle cx="-10" cy="29" r="4" /><circle cx="10" cy="29" r="4" />
        </g>
      </g>
      <g transform="translate(139 68) rotate(18)">
        <rect x="-24" y="-44" width="48" height="96" rx="8" fill="#e6bc72" stroke="#083d3d" strokeWidth="2.5" />
        <rect x="-24" y="-49" width="48" height="95" rx="8" fill="#fff9e9" stroke="#083d3d" strokeWidth="2.5" />
        <path d="M-19-2h38" stroke="#083d3d" strokeWidth="2" />
        <g fill="#df5034">
          <circle cx="-11" cy="-37" r="4.5" /><circle cx="11" cy="-37" r="4.5" /><circle cy="-26" r="4.5" />
          <circle cx="-11" cy="-15" r="4.5" /><circle cx="11" cy="-15" r="4.5" />
        </g>
        <circle cy="22" r="6.5" fill="#083d3d" />
      </g>
    </svg>
  )
}
