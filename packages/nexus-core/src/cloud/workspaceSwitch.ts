import { workspaceOperation } from '../storage/workspaceOperation.ts'
import type { BetaSession, Linked } from './betaSession'
import { setupIntent } from './setupRules.ts'

type SwitchOptions = {
  session: Pick<BetaSession, 'client' | 'isLinked' | 'exit'>
  linked: Linked
  busy: boolean
  project: boolean
  hint: string
  storage?: Pick<Storage, 'setItem'>
}

// The dialog can stay open while a save starts or a session is revoked.
// Do not change picker state until the user confirms and the checks still pass.
export function confirmWorkspaceSwitch({session, linked, busy, project, hint, storage}: SwitchOptions) {
  if (session.client !== 'mobile' || !session.isLinked(linked)) return 'Die Sitzung ist nicht mehr aktiv.'
  if (busy || workspaceOperation.isActive()) return 'Nexus arbeitet noch. Warte kurz und versuche es erneut.'
  if (project) {
    // Skip automatic reopening of this project once, without pausing its binding.
    try {
      if (!hint) throw new Error('scope')
      const picker = storage ?? window.sessionStorage
      picker.setItem('nx-pick-cloud', hint)
    } catch {
      return 'Die Auswahl konnte nicht geöffnet werden. Prüfe den lokalen Speicher.'
    }
  }
  if (hint) setupIntent(hint, 'clear')
  void session.exit('switch')
}
