import { useEffect, useRef, useState } from 'react'
import { PlugZap, Unplug } from 'lucide-react'

type Connection = { connected: boolean; parent?: string }
export type AgentRequest = Record<string, any>
export function useAgent(home: boolean, dispatch: (request: AgentRequest) => Promise<object>) {
  const agent = window.api?.agent
  const handler = useRef(dispatch)
  handler.current = dispatch
  const [state, setState] = useState<Connection>({ connected: false })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!agent) return
    const unsubscribe = agent.subscribe(async ({ id, request }) => {
      setBusy(true)
      try {
        const result = await handler.current(request)
        await agent.reply(id, { ...result, ok: true })
        if (request.action === 'home') window.location.reload()
        setMessage('Zuletzt · ' + request.action + ' · ' + new Date().toLocaleTimeString('de-DE'))
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Auftrag fehlgeschlagen.'
        setMessage(detail)
        await agent.reply(id, { ok: false, error: detail })
      } finally { setBusy(false) }
    })
    void agent.status().then(setState)
    return unsubscribe
  }, [agent])
  async function toggle() {
    if (!agent) return
    setBusy(true)
    setMessage('')
    try { setState(await (state.connected ? agent.stop() : agent.start(home))) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Keine Verbindung.') }
    finally { setBusy(false) }
  }
  return { ...state, message, busy, toggle, available: Boolean(agent), home }
}

export function AgentButton({ agent }: { agent: ReturnType<typeof useAgent> }) {
  if (!agent.available) return null
  const label = agent.connected ? 'Agent trennen' : agent.home ? 'Agenten-Ordner freigeben' : 'Agent verbinden'
  const scope = agent.parent || (agent.home ? 'Gewählter Ordner mit Workspaces' : 'Dieser Workspace')
  const description = scope + ' · Lokale Programme mit deinem Benutzerkonto können bis zum Trennen lesen und ändern.'
  return <div className="nx-agent-access" style={{ maxWidth: agent.home ? '100%' : 270, minWidth: 0 }}>
    <button className="nx-files-v7-button" data-agent-toggle type="button" disabled={agent.busy}
      title={description} onClick={() => void agent.toggle()}>
      {agent.connected ? <Unplug size={16} /> : <PlugZap size={16} />} {label}
    </button>
    <small style={{ display: 'block', overflowWrap: 'anywhere', marginTop: 5, opacity: .8 }} role="status">
      {agent.busy ? 'Verbindung aktiv …' : agent.message || description}
    </small>
  </div>
}
