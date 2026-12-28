import type { ApplicationCaptureCommand, createApplicationCommandOwner } from '../application/applicationCommands'
import { canonicalContent, instantEpoch } from '../planning/domain'
import type { Delivery, InboxApi } from './InboxView'

type Adapter = {
  owner: ReturnType<typeof createApplicationCommandOwner>
  receipt: (key: string) => string | undefined
  local: InboxApi['local']
}
export type Transport = {
  list: () => Promise<Delivery[]>
  resolve: (id: string, decision: 'saved' | 'dismissed') => Promise<void>
}

function buildCommand(entry: Delivery, expected: ApplicationCaptureCommand['expected']): ApplicationCaptureCommand {
  const { id, draft } = entry
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
      typeof draft?.title !== 'string' || !draft.title.trim() || draft.title.length > 140) throw new Error('Unbekannter Entwurf.')
  const base = { key: 'pilot:' + id, expected }
  const title = draft.title
  if (draft.kind === 'note' && typeof draft.content === 'string' && draft.content.length <= 4000) {
    return { ...base, kind: 'capture-note', fields: { title, content: draft.content } }
  }
  if (draft.kind === 'reminder' && typeof draft.msg === 'string' && draft.msg.length <= 4000 &&
      typeof draft.datetime === 'string' && Number.isFinite(instantEpoch(draft.datetime))) {
    return { ...base, kind: 'capture-reminder', fields: { title, msg: draft.msg, datetime: draft.datetime, repeat: 'none' } }
  }
  throw new Error('Dieser Eintrag wird vom lokalen Test nicht unterstützt.')
}

export function createInboxApi(adapter: Adapter, transport: Transport): InboxApi {
  const { owner, receipt, local } = adapter
  const reviewed = new WeakMap<Delivery, ApplicationCaptureCommand>()
  function current(entry: Delivery) {
    const command = reviewed.get(entry)
    if (!command || canonicalContent(command) !== canonicalContent(buildCommand(entry, command.expected))) {
      throw new Error('Die Vorschau hat sich geändert. Bitte neu laden.')
    }
    return command
  }
  return {
    local,
    async list() {
      const deliveries = await transport.list()
      const expected = owner.expected()
      for (const entry of deliveries) reviewed.set(entry, buildCommand(entry, expected))
      return deliveries
    },
    async save(entry) {
      const command = current(entry)
      const prior = receipt(command.key)
      // The persisted command includes the original revision. A response lost after
      // commit must be retried against that exact receipt, even across a reload.
      const request = prior ? buildCommand(entry, JSON.parse(prior).expected) : command
      if (prior && canonicalContent(request) !== prior) throw new Error('Der lokale Beleg gehört zu einem anderen Inhalt.')
      const result = await owner.execute(request)
      if (result.ok === false) throw new Error(result.message + (result.code === 'stale' ? ' Bitte den Eingang aktualisieren.' : ''))
      try { await transport.resolve(entry.id, 'saved') }
      catch { throw new Error('Lokal gespeichert. Die Rückmeldung fehlt noch. Aktualisiere den Eingang oder versuche es erneut.') }
    },
    async dismiss(entry) {
      const command = current(entry)
      if (receipt(command.key)) throw new Error('Bereits lokal gespeichert. Bitte das Speichern erneut bestätigen, um die Rückmeldung zu senden.')
      await transport.resolve(entry.id, 'dismissed')
    },
  }
}
