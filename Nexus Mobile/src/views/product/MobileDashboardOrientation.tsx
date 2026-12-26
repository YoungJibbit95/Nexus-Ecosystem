import React from 'react'
import { WalkthroughInvite } from '../../components/MobileWalkthrough'
import { workspace, localWorkspace } from '../../app/mobileWorkspace'
import { ChevronDown, Plus, Sparkles, ChevronRight, Zap } from 'lucide-react'
import { openProductTarget } from '../../app/useProductNavigation'
import { AttentionRow, CommitmentRow, MobileProductFrame, ProductStatus, type Navigate } from './MobileProductParts'
import type { useProductOverview } from './useProductOverview'

export function MobileDashboardOrientation({ state, navigate }: { state: ReturnType<typeof useProductOverview>; navigate: Navigate }) {
  const { overview } = state
  const usable = state.ready && !state.error && overview !== null
  const suggestion = overview?.current.length ? null : overview?.suggestion
  const alerts = overview?.attention.filter(item => item.key !== suggestion?.key && item.reasons.some(reason => reason !== 'unplanned')) || []
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })
  return <MobileProductFrame><div data-product-overview="dashboard" data-today-tasks={usable ? overview.todayTaskCount : undefined}>
    <header className="nx-date">
      <div className="nx-today-title">
        <h1><button className="nx-workspace-button" aria-label="Workspace wechseln" aria-haspopup="dialog"
          onClick={() => window.dispatchEvent(new Event('nx-open-workspace'))}>
          <span><strong>Heute <ChevronDown size={16}/></strong><small>{date}{!localWorkspace && ' · ' + workspace.name}</small></span>
        </button></h1>
        <WalkthroughInvite />
      </div>
      <div className="nx-today-actions">
        <button aria-label="ChatGPT Dots" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event('nx-open-dots'))}><Sparkles size={21}/></button>
        <button className="nx-create" aria-label="Neu erstellen" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event('nx-open-create'))}><Plus/></button>
      </div>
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
        <div className="nx-then"><h2>Als Nächstes</h2>
          <button onClick={() => openProductTarget({ kind: 'agenda', day: overview.day }, navigate)}>Agenda <ChevronRight size={16}/></button></div>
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
