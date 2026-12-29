import { useState, type FormEvent } from 'react'
import { LogOut } from 'lucide-react'
import { CloudAccount } from '@nexus/core/cloud/CloudAccountPanel'
import { useCloudHubAvailable } from '@nexus/core/cloud/hubAccess'
import { useMobileAccount } from '../../app/mobileAccount'
import { useTheme } from '../../store/themeStore'

import { Action, Group } from '../../views/settings/SettingsPrimitives'
import './mobileAccount.css'

function SignInForm() {
  const { signIn, notice, pending } = useMobileAccount()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!identifier.trim() || !password || pending) return
    void signIn(identifier, password)
    setPassword('')
  }

  return (
    <form className="nx-account-form" onSubmit={submit} aria-busy={pending}>
      <label>
        E-Mail oder Benutzername
        <input required name="username" autoComplete="username" autoCapitalize="none"
          spellCheck={false} value={identifier} onChange={event => setIdentifier(event.target.value)} />
      </label>
      <label>
        Passwort
        <input required name="password" type="password" autoComplete="current-password"
          value={password} onChange={event => setPassword(event.target.value)} />
      </label>
      {notice && <p className="nx-account-notice" role="status">{notice}</p>}
      <button type="submit" className="nx-account-primary" disabled={pending || !identifier.trim() || !password}>
        {pending ? 'Bitte warten …' : 'Anmelden'}
      </button>
    </form>
  )
}

export function MobileAccountScreen() {
  const { continueLocally, pending } = useMobileAccount()
  const mode = useTheme().mode
  return (
    <main className="nx-account-start" data-mode={mode}>
      <section className="nx-account-card" aria-labelledby="nx-account-title">
        <h1 id="nx-account-title">Bei Nexus anmelden</h1>
        <p>Verbinde dein Nexus-Konto mit diesem Gerät.</p>
        <SignInForm />
        <button type="button" className="nx-account-local" disabled={pending} onClick={continueLocally}>
          Lokal fortfahren
        </button>
      </section>
    </main>
  )
}

export function MobileAccountSettings() {
  const eligible=useCloudHubAvailable()
  const { session, notice, signOut } = useMobileAccount()
  if (import.meta.env.MODE === 'cloud-beta') return <CloudAccount/>
  if (!session) return <SignInForm />
  const { user, deviceApprovalPending } = session
  return <>
    <p className="nx-account-name"><strong>{user.username}</strong></p>
    {user.email && <p className="nx-account-notice">
      {user.email}{user.emailVerified ? '' : ' · E-Mail-Bestätigung ausstehend'}
    </p>}
    {deviceApprovalPending && <p className="nx-account-notice" role="status">
      Die Freigabe dieses Geräts steht aus. Melde dich nach der Gerätefreigabe erneut an.
    </p>}
    {notice && <p className="nx-account-notice" role="status">{notice}</p>}
    {eligible && !deviceApprovalPending && <CloudAccount compact/>}
    <Group title="Sitzung">
      <Action label="Abmelden" icon={LogOut} onClick={() => { void signOut() }} />
    </Group>
  </>
}
