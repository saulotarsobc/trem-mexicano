import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameCommand } from '../shared/remote'
import type { GameReply, GameRequest, Snapshot } from '../shared/phone'

const authorization = 'Bearer ' + location.hash.slice(1)

export function useGame() {
  const [state, setState] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const reading = useRef<AbortController | null>(null)
  const writing = useRef(false)

  const request = useCallback(async (change: GameRequest) => {
    // A pending refresh must never replace the response to a newer command.
    if (writing.current || (!change && reading.current)) return false
    const controller = new AbortController()
    if (change) {
      reading.current?.abort()
      writing.current = true
      setSending(true)
      setError('')
    } else {
      reading.current = controller
    }
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const response = await fetch('/api/game', {
        method: change ? 'POST' : 'GET',
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: change ? JSON.stringify(change) : undefined,
        signal: controller.signal, cache: 'no-store',
      })
      const data: GameReply = await response.json()
      if (!data.state) throw new Error()
      setState(current => current?.revision === data.state.revision ? current : data.state)
      setConnected(true)
      if (data.error) setError(data.error)
      else if (change) setError('')
      else setError(previous => previous === offline ? '' : previous)
      return response.ok
    } catch {
      if (!change && writing.current) return false
      setConnected(false)
      setError(change ? 'Sem confirmação do placar. Confira os pontos antes de tentar novamente.' : offline)
      return false
    } finally {
      clearTimeout(timeout)
      if (change) {
        writing.current = false
        setSending(false)
      } else reading.current = null
    }
  }, [])

  const refresh = useCallback(() => { void request(null) }, [request])
  useEffect(() => {
    if (!location.hash.slice(1)) return
    refresh()
    const poll = () => { if (!document.hidden) refresh() }
    const timer = setInterval(poll, 2000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
      reading.current?.abort()
    }
  }, [refresh])

  function send(command: GameCommand, revision = state?.revision) {
    return revision ? request({ command, revision }) : Promise.resolve(false)
  }
  return { state, connected, sending, error, send, refresh }
}

const offline = 'Sem conexão. Confira o Wi-Fi e leia o QR Code novamente se a sessão mudou.'
