import React from 'react'
import { CalendarDays, ChevronRight, Zap } from 'lucide-react'
import { openProductTarget } from '../../app/useProductNavigation'
import { AttentionRow, CaptureActions, CommitmentRow, MobileProductFrame, ProductStatus, type Navigate } from './MobileProductParts'
import type { useProductOverview } from './useProductOverview'

export function MobileDashboardOrientation({ state, navigate }: { state: ReturnType<typeof useProductOverview>; navigate: Navigate }) {
  const { overview } = state
  const usable = state.ready && !state.error && overview !== null
  const suggestion = overview?.current.length ? null : overview?.suggestion
  const alerts = overview?.attention.filter(item => item.key !== suggestion?.key && item.reasons.some(reason => reason !== 'unplanned')) || []
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
  return <MobileProductFrame><div data-product-overview="dashboard" data-today-tasks={usable ? overview.todayTaskCount : undefined}>
    <header className="nx-date"><div><p>{date}</p><h1>Heute</h1></div>
      <button disabled={!usable || state.operation.kind !== 'idle'} onClick={() => overview && openProductTarget({ kind: 'agenda', day: overview.day }, navigate)}>
        <CalendarDays size={18}/>Agenda</button>
    </header>
    <ProductStatus state={state}/>
    <fieldset disabled={!usable || state.operation.kind !== 'idle'}>{usable && <>
      <section className="nx-focus" aria-label="Jetzt">
        <p className="nx-kicker">{suggestion ? 'Vorschlag für jetzt' : 'Jetzt'}</p>
        {overview.current.length ? <>
          {overview.overlappingNow && <p>Mehrere Planzeiten überschneiden sich.</p>}
          <ul><CommitmentRow item={overview.current[0]} zone={overview.timeZone} navigate={navigate}/></ul>
          {overview.current.length > 1 && <p>{overview.current.length - 1} weitere laufende Planzeiten in der Agenda.</p>}
        </> : suggestion ? <ul><AttentionRow item={suggestion} navigate={navigate}/></ul> :
          <><h2>Dein Tag ist noch frei.</h2><button onClick={() => navigate?.('calendar')}>Zeit einplanen</button></>}
      </section>
      <section className="nx-next" aria-label="Als Nächstes">
        <div className="nx-then"><h2>Als Nächstes</h2><CaptureActions navigate={navigate} disabled={!usable || state.operation.kind !== "idle"}/></div>
        {overview.next.length ? <ul><CommitmentRow item={overview.next[0]} zone={overview.timeZone} navigate={navigate}/></ul> :
          <p>Keine weiteren Planzeiten eingetragen.</p>}
      </section>
      <section className="nx-alerts" aria-label="Aufmerksamkeit">
        <button onClick={() => navigate?.('flux')}><Zap size={19}/><span>Aufmerksamkeit in Flux</span><strong>{alerts.length}</strong><ChevronRight size={17}/></button>
        {!!alerts.length && <details><summary>{alerts[0].title}</summary><ul><AttentionRow item={alerts[0]} navigate={navigate}/></ul></details>}
      </section>
    </>}</fieldset>
  </div></MobileProductFrame>
}
