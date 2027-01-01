import type { MainCloud } from './projectLinks'
import { identity, errorCode, retrySeconds, localScope, type BetaCloud, type Client, type Identity, type Workspace, type NoteLabel } from './betaAccount.ts'
import { projectIntent } from './createIntent.ts'
import { connectDevice } from './nativeChannel.ts'
import type { Channel } from './workspaceSync'

// Keep passive resumption separate from a login that the user initiated.
// Never surface raw bridge errors or treat an unknown failure as a logout.
export function savedLoginIssue(error: unknown) {
  const code = errorCode(error)
  const retry = ['keychain','storage-read','session-damaged','offline','unavailable'].includes(code)
  const hint = code === 'unavailable'
    ? 'Die gespeicherte Anmeldung konnte nicht geprüft werden. Prüfe sie erneut oder arbeite lokal weiter.'
    : code === 'expired' || code === 'unauthorized'
    ? 'Die gespeicherte Sitzung ist abgelaufen. Melde dich erneut an.'
    : undefined
  return { retry, hint }
}

export type BetaRuntime = {
  chatPlanning?: import('./cerebriChat').ChatPlanning
  agentBrief?: () => ReturnType<typeof import('./agentActions').agentBrief>
  notes: () => NoteLabel[]
  hubFiles?: () => import('./HubFiles').HubFile[]
  openCode?: (id:string) => void
  importCopy?: (title: string, text: string) => void
  start: (channel: Channel, account: Identity) => () => void
  save: () => Promise<boolean>
}
export type OpenWorkspace = (scope: Workspace) => Promise<BetaRuntime>
export type Linked = {
  auth: Identity, workspace: Workspace, runtime: BetaRuntime,
  device: string, signal: AbortSignal
}

const profileKey = 'nx-cloud-beta-resume-v1'
// A picker hint is never a resume ticket or a project binding.
const pickerKey = 'nx-cloud-last-picked-v1'
const signedOut = 'nx-cloud-beta-signed-out'
const fatal = (e: unknown) => ['unauthorized', 'forbidden', 'expired'].includes(errorCode(e))

// Only an opaque local scope is remembered. Resume requires native login,
// current role, workspace membership and the original device credential.
export class BetaSession {
  private operation = new AbortController()
  private stop?: () => void
  private exiting = false
  private runtime?: BetaRuntime
  private scopeLocked = false
  private previous?: Identity
  private refreshing?: Promise<Identity>
  private busy = false
  private linked?: Linked
  readonly main?: MainCloud
  readonly native: BetaCloud
  readonly client: Client
  private readonly enter: OpenWorkspace
  private readonly lock: () => void
  private readonly finish: (message: string) => void
  private readonly storage: Pick<Storage,'getItem'|'setItem'|'removeItem'>
  constructor(
    native: BetaCloud,
    client: Client,
    enter: OpenWorkspace,
    lock: () => void,
    finish: (message: string) => void,
    storage: Pick<Storage,'getItem'|'setItem'|'removeItem'>,
    main?: MainCloud,
  ) {
    if (main && (main.mobile === true) !== (client === 'mobile')) throw new Error('scope')
    this.main = main
    this.native = native
    this.client = client
    this.enter = enter
    this.lock = lock
    this.finish = finish
    this.storage = storage
  }

  async begin(login = false) {
    if (this.exiting || this.scopeLocked || this.previous) throw new Error('scope')
    if ((await this.native.profile())?.beta !== true) throw new Error('forbidden')
    if (!login && this.storage.getItem(signedOut)) return null
    const account = login ? await this.native.login() : await this.native.current()
    if (account == null) return null
    // A native resolve() with no payload can arrive as an empty dictionary.
    if (!login && this.client === 'mobile' && Object.getPrototypeOf(account) === Object.prototype &&
        Object.keys(account).length === 0) return null
    const auth = identity(account)
    this.previous = auth
    this.storage.removeItem(signedOut)
    return auth
  }

  private listRetryAt = 0

  private async readWorkspaces(auth: Identity) {
    const remaining = this.listRetryAt - Date.now()
    if (remaining > 0) {
      throw Object.assign(Error('rate_limited'), { retryAfterSeconds: Math.ceil(remaining / 1000) })
    }
    try {
      return await this.native.workspaces({ account: auth.account })
    } catch (error) {
      if (errorCode(error) === 'rate_limited') {
        this.listRetryAt = Math.max(this.listRetryAt, Date.now() + (retrySeconds(error) ?? 60) * 1000)
      }
      throw error
    }
  }

  async list() {
    const auth = this.previous!
    this.ensure(auth)
    const { items } = await this.readWorkspaces(auth)
    this.ensure(auth)
    const project = this.main?.project
    const remembered = this.main && (!this.main.mobile || project)
      ? project && this.main.links.get(project.id)?.scope
      : this.storage.getItem(profileKey)
    let picked: string | null = null
    if (this.main && !project) {
      try { picked = this.storage.getItem(pickerKey) } catch { /* Optional display hint. */ }
    }
    const scopes = remembered || picked
      ? await Promise.all(items.map(item => localScope(this.client, auth.account, item.id)))
      : []
    const pending = project && !this.main?.links.get(project.id)
      ? await (await projectIntent(this.storage,this.client,auth.account,project.id)).pending(items)
      : undefined
    this.ensure(auth)
    return {
      items, pending,
      selected: remembered ? items[scopes.indexOf(remembered)] : undefined,
      lastChoice: picked ? items[scopes.indexOf(picked)] : undefined,
    }
  }

  async createProject(name: string) {
    const main = this.main
    const local = main?.project?.id
    if (!main || !local || this.busy || this.scopeLocked || main.links.get(local) ||
        !name.trim() || name.trim().length > 72 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(name)) throw new Error('scope')
    this.busy = true
    try {
      const auth = await this.refresh()
      const before = await this.readWorkspaces(auth)
      this.ensure(auth)
      const pending = await projectIntent(this.storage,this.client,auth.account,local)
      const title = name.trim()
      this.ensure(auth)
      if (main.links.get(local)) throw Error('scope')
      const job = await pending.begin(title,before.items)
      this.ensure(auth)
      const created = await this.native.createWorkspace({ account: auth.account, name: title, id: job.id })
      if (created.id!==job.id || created.name!==title) throw Error('scope')
      const scope = await localScope(this.client, auth.account, created.id)
      this.ensure(auth)
      job.verify()
      try {
        main.links.reserve(local, scope)
        main.links.check(local, scope, true)
      } catch {
        throw Error('setup-incomplete')
      }
      job.finish()
      return created
    } finally { this.busy = false }
  }

  async openOriginal(workspace: Workspace) {
    const main = this.main
    if (!main?.openLocal || main.project) return false
    const auth = await this.refresh()
    const scope = await localScope(this.client, auth.account, workspace.id)
    this.ensure(auth)
    const local = main.links.owner(scope)
    if (!local) return false
    await this.exit('dismiss')
    main.openLocal(local)
    return true
  }

  private ensure(auth: Identity) {
    if (!auth || this.exiting || auth !== this.previous) throw new Error('unauthorized')
    identity(auth)
  }

  async connect(workspace: Workspace, explicit: boolean): Promise<Linked> {
    if (this.busy || this.exiting || this.scopeLocked) throw new Error('scope')
    this.busy = true
    try {
      const auth = await this.refresh()
      const id = await localScope(this.client, auth.account, workspace.id)
      this.ensure(auth)
      const main = this.main
      const local = main?.project?.id
      if (main && local) main.links.check(local, id, explicit)
      else if (main?.links.owner(id) || (!explicit && ((main && !main.mobile) || id !== this.storage.getItem(profileKey)))) {
        throw new Error('unpaired')
      }
      const signal = this.operation.signal
      const { channel } = await connectDevice(this.native, id, workspace.id, auth, signal,
        () => { void this.exit('revoked') }, this.client, explicit)
      this.ensure(auth)
      this.scopeLocked = true
      this.runtime = await this.enter({ id, name: workspace.name })
      this.ensure(auth)
      if (main && local) {
        main.links.check(local, id, explicit)
        main.links.pause(local, id, false)
      }
      this.stop = this.runtime.start(channel, auth)
      if (!main || (main.mobile && !local)) this.storage.setItem(profileKey, id)
      if (main) {
        try { this.storage.setItem(pickerKey, id) } catch { /* Sync is already running. */ }
      }
      this.linked = { auth, workspace, runtime: this.runtime, device: channel.device, signal }
      return this.linked
    } catch (e) {
      if (this.scopeLocked || fatal(e)) void this.exit('revoked')
      throw e
    } finally { this.busy = false }
  }

  isLinked(linked: Linked) {
    return this.linked === linked && this.previous === linked.auth && !this.exiting && !linked.signal.aborted
  }

  // Returning from ChatGPT wakes both the account and the grant dialog.
  // Share only this session's in-flight identity check, never a write or its result.
  refresh() {
    if (this.exiting) return Promise.reject(new Error('unauthorized'))
    return this.refreshing ??= this.checkIdentity().finally(() => { this.refreshing = undefined })
  }

  private async checkIdentity() {
    const current = this.previous!
    try {
      this.ensure(current)
      const next = identity(await this.native.refresh({ account: current.account }), current.account)
      this.ensure(current)
      // Changes to the expiry require reopening the device-scoped native session.
      if (this.linked && next.expiresAt !== current.expiresAt) {
        void this.exit('renew')
        throw new Error('expired')
      }
      if (!next.agentPlanTier) delete current.agentPlanTier
      Object.assign(current, next)
      return current
    } catch (e) {
      if (fatal(e)) void this.exit('revoked')
      throw e
    }
  }

  async exit(reason: 'dismiss'|'pause'|'logout'|'workspace'|'revoked'|'renew'|'switch') {
    if (this.exiting) return
    this.exiting = true
    this.stop?.()
    this.operation.abort()
    const keepEditor = reason !== 'switch' && this.main &&
      (this.main.project || (!this.scopeLocked && (!this.main.mobile || reason==='dismiss')))
    if (!keepEditor) this.lock()
    const auth = this.previous
    this.previous = undefined
    const logout = reason === 'logout' || reason === 'revoked'
    let saved = true, confirmed = true
    try {
      if ((!this.main || this.main.mobile) && reason !== 'renew') this.storage.removeItem(profileKey)
      const project = this.main?.project
      if (project && this.main && (reason === 'pause' || (logout && this.linked))) {
        const scope = this.main.links.get(project.id)?.scope
        if (scope) this.main.links.pause(project.id, scope, true)
      }
      if (logout) {
        this.storage.setItem(signedOut, '1')
        this.storage.removeItem(pickerKey)
      }
    } catch { saved = false }
    if (this.runtime) {
      try { if (!await this.runtime.save()) saved = false }
      catch { saved = false }
    }
    if (auth && logout) {
      try { await this.native.signOut({ account: auth.account }) }
      catch { confirmed = false }
    }
    const message = !saved ? 'Speichern nicht bestätigt. Lokalen Stand vor dem Neustart prüfen.'
      : !confirmed ? 'Lokal getrennt. Die Abmeldung beim Server wurde nicht bestätigt.'
      : reason === 'revoked' ? 'Zugriff beendet. Bitte Sitzung, Rolle und Gerätefreigabe prüfen.' : ''
    if (keepEditor && this.main) this.main.dismiss(message, reason === 'renew')
    else this.finish(message)
  }
}
