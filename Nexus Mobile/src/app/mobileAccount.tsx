import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { requestJsonWithPolicy } from '@nexus/api/control/utils'
import { resolveControlApiBaseUrl } from './mobileAppConfig'
import { createMobileCloudFetch } from './mobileCloudFetch'

const SESSION_KEY = 'nx-mobile-account-session-v1'
const LOCAL_START_KEY = 'nx-mobile-open-local-v1'
const DEVICE_KEY = 'nx-mobile-device-id-v1'
export const MOBILE_DEVICE_LABEL = 'Nexus Mobile'

type AccountSession = {
  token: string
  expiresAt: number
  user: {
    id: string
    username: string
    email: string | null
    emailVerified: boolean
    role?: string
    paymentTier?: string
  }
  deviceApprovalPending: boolean
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseMobileAccountSession(payload: unknown): AccountSession | null {
  if (!record(payload) || payload.ok === false) return null
  const item = record(payload.item) ? payload.item : payload
  const { token, expiresAt, user } = item
  if (typeof token !== 'string' || !token.trim() || typeof expiresAt !== 'number'
      || !Number.isFinite(expiresAt) || expiresAt <= Date.now() || !record(user)) return null
  if (typeof user.id !== 'string' || !user.id.trim() || typeof user.username !== 'string' || !user.username.trim()) return null

  return {
    token: token.trim(),
    expiresAt,
    user: {
      id: user.id,
      username: user.username,
      email: typeof user.email === 'string' ? user.email : null,
      emailVerified: user.emailVerified === true,
      ...(typeof user.role==='string'?{role:user.role}:{}),
      paymentTier: typeof user.paymentTier === 'string' ? user.paymentTier : undefined,
    },
    deviceApprovalPending: item.deviceApprovalPending === true ||
      (item.deviceVerificationRequired === true && item.deviceVerified !== true),
  }
}

function storeSession(baseUrl: string, session: AccountSession | null) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ baseUrl, session }))
    else sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Sign-in remains usable in memory when the WebView denies browser storage.
  }
}

function readSession(baseUrl: string) {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')
    if (record(stored) && stored.baseUrl === baseUrl) {
      const session = parseMobileAccountSession(stored.session)
      if (session) return session
    }
  } catch {
    // A damaged session must not block local startup.
  }
  storeSession(baseUrl, null)
  return null
}

function hasLocalStartPreference() {
  try { return localStorage.getItem(LOCAL_START_KEY) === '1' } catch { return false }
}

function getDeviceId() {
  const create = () => `nx-mobile-${Array.from(crypto.getRandomValues(new Uint8Array(12)),
    byte => byte.toString(16).padStart(2, '0')).join('')}`
  try {
    const existing = localStorage.getItem(DEVICE_KEY)
    if (existing) return existing
    const id = create()
    localStorage.setItem(DEVICE_KEY, id)
    return id
  } catch {
    return create()
  }
}

function signInMessage(status: number) {
  if (status === 401) return 'E-Mail, Benutzername oder Passwort stimmt nicht.'
  if (status === 403) return 'Dieses Konto darf sich auf diesem Gerät derzeit nicht anmelden.'
  if (status === 429) return 'Zu viele Anmeldeversuche. Bitte warte etwas und versuche es erneut.'
  return 'Die Anmeldung ist gerade nicht möglich. Bitte versuche es erneut.'
}

function useMobileAccountState() {
  const baseUrl = useMemo(resolveControlApiBaseUrl, [])
  const [session, setSession] = useState(() => (import.meta.env.MODE === 'cloud-acceptance' || import.meta.env.MODE === 'cloud-beta') ? null : readSession(baseUrl))
  const [localStart, setLocalStart] = useState(() => import.meta.env.MODE === 'cloud-acceptance' || import.meta.env.MODE === 'cloud-beta' || hasLocalStartPreference())
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [deviceId] = useState(getDeviceId)
  const operation = useRef(false)
  const fetchImpl = useMemo(() => createMobileCloudFetch(baseUrl), [baseUrl])
  const deviceHeaders = useMemo(() => ({
    Accept: 'application/json',
    'X-Nexus-Device-Id': deviceId,
    'X-Nexus-Device-Label': MOBILE_DEVICE_LABEL,
  }), [deviceId])

  const clearSession = useCallback((message: string) => {
    storeSession(baseUrl, null)
    setSession(null)
    setLocalStart(true)
    setNotice(message)
  }, [baseUrl])

  const expireSession = useCallback(() => {
    clearSession('Deine Sitzung ist abgelaufen. Melde dich erneut an, um Nexus Cloud zu nutzen.')
  }, [clearSession])

  useEffect(() => {
    if (!session) return
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      clearTimeout(timer)
      const remaining = session.expiresAt - Date.now()
      if (remaining <= 0) expireSession()
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [expireSession, session])

  async function signIn(identifier: string, password: string) {
    if (operation.current) return false
    operation.current = true
    setPending(true)
    setNotice('')
    try {
      const response = await requestJsonWithPolicy(`${baseUrl}/auth/login`, {
        method: 'POST',
        fetchImpl,
        headers: { ...deviceHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password, rememberSession: false }),
        timeoutMs: 9_000,
      })
      const next = response.ok ? parseMobileAccountSession(response.data) : null
      if (!next) {
        setNotice(signInMessage(response.status))
        return false
      }
      storeSession(baseUrl, next)
      setSession(next)
      return true
    } catch {
      setNotice('Nexus Cloud ist gerade nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.')
      return false
    } finally {
      operation.current = false
      setPending(false)
    }
  }

  async function signOut() {
    if (!session || operation.current) return
    operation.current = true
    setPending(true)
    const token = session.token
    clearSession('Du wurdest auf diesem Gerät abgemeldet.')
    try {
      const response = await requestJsonWithPolicy(`${baseUrl}/auth/logout`, {
        method: 'POST',
        fetchImpl,
        headers: { ...deviceHeaders, Authorization: `Bearer ${token}` },
        timeoutMs: 9_000,
      })
      if (!response.ok || response.status !== 200 || !record(response.data) || response.data.ok !== true) throw new Error()
    } catch {
      setNotice('Du bist auf diesem Gerät abgemeldet. Die Bestätigung von Nexus Cloud steht aus.')
    } finally {
      operation.current = false
      setPending(false)
    }
  }

  function continueLocally() {
    setLocalStart(true)
    setNotice('')
    try { localStorage.setItem(LOCAL_START_KEY, '1') } catch { /* Optional preference. */ }
  }

  return { session, localStart, notice, pending, deviceId, baseUrl, fetchImpl, signIn, signOut, continueLocally, expireSession }
}

const MobileAccountContext = createContext<ReturnType<typeof useMobileAccountState> | null>(null)

export function MobileAccountProvider({ children }: { children: ReactNode }) {
  return <MobileAccountContext.Provider value={useMobileAccountState()}>{children}</MobileAccountContext.Provider>
}

export function useMobileAccount() {
  const account = useContext(MobileAccountContext)
  if (!account) throw new Error('MobileAccountProvider fehlt')
  return account
}
