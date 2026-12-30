import { DotAddress } from '../dots/DotAddress'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, CircleHelp, Contrast, Moon, Search, Waves, X } from 'lucide-react'
import { MobileSheet, MobileViewHeader } from '../../components/mobile/MobileViewContract'
import { useTheme } from '../../store/themeStore'
import { AppleSettings } from './AppleSettings'
import { MODULES } from './settingsConstants'
import { Action, Group, Toggle } from './SettingsPrimitives'
import { SettingsModulePanels } from './SettingsModulePanels'
import { SettingsTransfer } from './SettingsTransfer'
import { SettingsWorkspaceModule } from './SettingsWorkspaceModule'
import { PersonalChat, hasPlanChat } from '@nexus/core/cloud/PersonalChat'
import { MobileAccountSettings } from '../../components/mobile/MobileAccountScreen'
import type { Confirmation, ModuleId } from './settingsTypes'
import './mobileSettings.css'

const normalize = (text: string) => text.toLocaleLowerCase('de-DE')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')

function Overview({ query, search, open, onHelp }: {
  onHelp?: () => void
  query: string
  search: (value: string) => void
  open: (id: ModuleId) => void
}) {
  const theme = useTheme()
  const input = useRef<HTMLInputElement>(null)
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean)
  const matches = (text: string) => words.every(word => normalize(text).includes(word))
  const results = MODULES.filter(item => matches([item.title, item.group, item.terms].join(' ')))
  const quick = [
    { label: 'Dunkelmodus', icon: Moon, terms: 'dunkel hell dark mode', checked: theme.mode === 'dark',
      onChange: (enabled: boolean) => theme.setMode(enabled ? 'dark' : 'light') },
    { label: 'Bewegung reduzieren', icon: Waves, terms: 'animationen effekte', checked: theme.qol.reducedMotion,
      onChange: (reducedMotion: boolean) => theme.setQOL({ reducedMotion }) },
    { label: 'Kontrast erhöhen', icon: Contrast, terms: 'barrierefreiheit lesbarkeit', checked: theme.qol.highContrast,
      onChange: (highContrast: boolean) => theme.setQOL({ highContrast }) },
  ].filter(item => matches(item.label + ' ' + item.terms))
  return <>
    <MobileViewHeader title="Einstellungen" right={onHelp && <button className="nt-link" aria-label="Kurztour öffnen" onClick={onHelp}><CircleHelp size={22} /></button>} />
    <div className="ns-body">
      <div className="ns-search">
        <Search size={19} aria-hidden />
        <input ref={input} type="search" placeholder="Einstellungen suchen" aria-label="Einstellungen suchen"
          value={query} onChange={event => search(event.target.value)} />
        {query && <button className="nx-touch-icon" aria-label="Suche löschen"
          onClick={() => { search(''); input.current?.focus() }}><X size={18}/></button>}
      </div>
      {quick.length > 0 && <Group title="Schnellzugriff">
        {quick.map(item => <Toggle key={item.label} {...item} />)}
      </Group>}
      {Array.from(new Set(results.map(item => item.group))).map(group => <Group key={group} title={group}>
        {results.filter(item => item.group === group).map(item =>
          <Action next label={item.title} icon={item.icon} key={item.id} onClick={() => open(item.id)} />
        )}
      </Group>)}
      {!results.length && !quick.length && <p className="ns-empty" role="status">Keine passenden Einstellungen gefunden.</p>}
    </div>
  </>
}

export function MobileSettingsShell({ onOpenWalkthrough }: { onOpenWalkthrough?: () => void } = {}) {
  const [page, setPage] = useState<ModuleId | null>(null)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, confirm] = useState<Confirmation | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const previous = useRef<{ top: number; label: string } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const current = MODULES.find(item => item.id === page)

  function notify(message: string) {
    window.clearTimeout(timer.current)
    setNotice(message)
    timer.current = window.setTimeout(() => setNotice(''), 3500)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (!scroll.current) return
    if (current) {
      scroll.current.scrollTop = 0
      back.current?.focus({ preventScroll: true })
    } else if (previous.current) {
      const { top, label } = previous.current
      scroll.current.scrollTop = top
      const origin = Array.from(scroll.current.querySelectorAll('button')).find(node => node.getAttribute('aria-label') === label)
      origin?.focus({ preventScroll: true })
      previous.current = null
    }
  }, [current])

  function open(id: ModuleId) {
    previous.current = { top: scroll.current?.scrollTop || 0, label: MODULES.find(item => item.id === id)!.title }
    setPage(id)
  }
  function goBack() {
    setNotice('')
    setPage(null)
  }

  return <div data-overview={!current} className="nx-mobile-view-screen ns-settings" onKeyDown={event => {
    if (event.key === 'Escape' && page && !pending && !(event.target as Element).closest('dialog')) {
      event.preventDefault()
      goBack()
    }
  }}>
    {current && <header className="ns-header">
      <button type="button" className="nx-touch-icon" aria-label="Zurück" onClick={goBack} ref={back}>
        <ChevronLeft size={24}/>
      </button>
      <h1>{current.title}</h1>
    </header>}
    <div className="ns-scroll" ref={scroll}>
      {!current ? <Overview onHelp={onOpenWalkthrough} query={query} search={setQuery} open={open} /> :
        <div className="ns-body" key={page}>
          {page === 'account' ? <><MobileAccountSettings />{hasPlanChat() && <PersonalChat settings />}</> :
           page === 'dots' ? <DotAddress /> :
           page === 'apple' ? <AppleSettings /> :
           page === 'workspace' ? <SettingsWorkspaceModule notify={notify} confirm={confirm} onOpenWalkthrough={onOpenWalkthrough} /> :
           page === 'presets' || page === 'transfer' ? <SettingsTransfer page={page} notify={notify} confirm={confirm} /> :
           <SettingsModulePanels page={page} />}
        </div>}
    </div>
    {notice && <div role="status" className="ns-notice">{notice}</div>}
    <MobileSheet open={!!pending} title={pending?.title} onClose={() => confirm(null)}>
      {pending && <div className="ns-confirm">
        <p>{pending.message}</p>
        <button type="button" onClick={() => { confirm(null); pending.run() }}>{pending.action}</button>
        <button type="button" data-initial-focus onClick={() => confirm(null)}>Abbrechen</button>
      </div>}
    </MobileSheet>
  </div>
}
