import { useEffect, useRef, useState, type ReactNode } from 'react'
import { playerNameError } from '../../shared/remote'
import type { Player } from './game'
import { Modal } from './Modal'

export function PlayerDialog({ players, player, onSave, onClose, disabled, children }: {
  players: Player[]
  player?: Player
  onSave: (name: string) => void
  onClose: () => void
  disabled?: boolean
  children?: ReactNode
}) {
  const [name, setName] = useState(player?.name ?? '')
  const input = useRef<HTMLInputElement>(null)
  const error = playerNameError(players, name, player?.id)
  const canSave = !disabled && !error && name.trim().normalize() !== player?.name

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  return (
    <Modal title={player ? 'Renomear jogador' : 'Adicionar jogador'} onClose={onClose}>
      <form className="player-form" onSubmit={event => {
        event.preventDefault()
        if (canSave) onSave(name)
      }}>
        <label htmlFor="player-name">Nome do jogador</label>
        <input id="player-name" ref={input} value={name} maxLength={40} autoComplete="off"
          aria-invalid={Boolean(name.trim() && error)} placeholder="Ex.: Marina"
          onChange={event => setName(event.target.value.replace(/\p{Cc}/gu, ''))} />
        {name.trim() && error && <p className="field-error" role="alert">{error}</p>}
        {children}
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={onClose}>Cancelar</button>
          <button className="button button-primary" disabled={!canSave}>{player ? 'Salvar' : 'Adicionar'}</button>
        </div>
      </form>
    </Modal>
  )
}
