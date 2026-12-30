import { InlineViewTools } from '../../app/InlineViewTools';
import React from 'react'
import { ArrowRight, CalendarDays, CalendarPlus, Clock3, LayoutGrid, SlidersHorizontal, Target, Zap } from 'lucide-react'
import { useTheme } from '../../store/themeStore'
import { Glass } from '../../components/Glass'
import { openProductTarget } from '../../app/useProductNavigation'
import { AttentionRow, CommitmentRow, ProductCapture, ProductStatus, type Navigate } from './ProductOverviewParts'
import { useProductOverview } from './useProductOverview'

export function DashboardOverview({ navigate, prefetch, editLayout, onEditLayout }: {
  navigate?: Navigate
  prefetch?: (view: 'calendar' | 'flux') => void
  editLayout: boolean
  onEditLayout: () => void
}) {
  const state = useProductOverview(), { overview } = state
  const accent = useTheme(theme => theme.accent)
  const shownSuggestion = overview?.current.length ? null : overview?.suggestion
  const attention = overview?.attention.filter(item => item.key !== shownSuggestion?.key && item.reasons.some(reason => reason !== 'unplanned')) || []
  const usable = state.ready && !state.error && overview !== null
  const busy = state.operation.kind !== 'idle'
  const date = usable ? new Date(overview.now) : null

  return <section className="nx-product-overview nx-product-dashboard" style={{ '--nx-product-accent': accent } as React.CSSProperties}
    data-product-overview="dashboard" data-today-tasks={usable ? overview.todayTaskCount : undefined}>
    <header className="nx-product-header">
      <div className="nx-product-identity">
        <div className="nx-product-emblem" aria-hidden="true">
          {usable && date ? <><span>{date.toLocaleDateString('de-DE', { timeZone: overview.timeZone, month: 'short' })}</span>{overview.day.slice(-2)}</> : <CalendarDays />}
        </div>
        <div>
          <h1>Dein Tag</h1>
          {usable && date && <p>{date.toLocaleDateString('de-DE', { timeZone: overview.timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>}
        </div>
      </div>
      <ProductCapture navigate={navigate} disabled={!usable || busy} />
      <InlineViewTools />
    </header>
    <ProductStatus state={state} />
    <fieldset className="nx-product-content" disabled={busy || !usable}>
      {usable && <>
        <div className="nx-product-orientation">
          <Glass gradient disablePulse className="nx-product-focus-panel">
            <section className="nx-product-now" aria-label="Jetzt">
              <h2><Target aria-hidden="true" />{overview.current.length ? (overview.overlappingNow ? 'Gleichzeitig geplant' : 'Jetzt geplant') : 'Nächster Schritt'}</h2>
              {overview.current.length ? <>
                {overview.overlappingNow && <p className="nx-product-notice">Zeitkonflikt. Prüfe die Überschneidung in der Agenda.</p>}
                <ul className="nx-product-list">{overview.current.map(item =>
                  <CommitmentRow key={item.key} item={item} zone={overview.timeZone} navigate={navigate} current now={overview.now} />
                )}</ul>
              </> : shownSuggestion ? <>
                <svg viewBox="0 0 280 108" className="nx-daily-thread" aria-hidden="true">{Array.from({length: 17}, (_, i) => <path key={i} d={"M0 94 C120 80, 146 "+(10+i*5)+", 280 "+(7+i*4)} />)}</svg>
                <ul className="nx-product-list"><AttentionRow item={shownSuggestion} featured navigate={navigate} /></ul>
              </> : <p className="nx-product-empty">Gerade ist kein Termin oder Arbeitsblock eingetragen. Plane deine Zeit in der Agenda.</p>}
            </section>
          </Glass>
          <section aria-label="Als Nächstes" className="nx-product-next">
            <div className="nx-product-section-heading">
              <h2><Clock3 aria-hidden="true" />Als Nächstes</h2>
              <button className="nx-product-primary" type="button" disabled={!navigate}
                onPointerEnter={() => prefetch?.('calendar')} onFocus={() => prefetch?.('calendar')}
                onClick={() => openProductTarget({ kind: 'agenda', day: overview.day }, navigate)}>
                <CalendarDays size={16} aria-hidden="true" />Agenda öffnen
              </button>
            </div>
            {overview.next.length ? <ul className="nx-product-list">{overview.next.slice(0, 3).map(item =>
              <CommitmentRow key={item.key} item={item} zone={overview.timeZone} navigate={navigate} />
            )}</ul> : <p className="nx-product-empty"><CalendarPlus aria-hidden="true" />Keine weiteren Planzeiten eingetragen.</p>}
          </section>
        </div>
        <section className="nx-product-attention" aria-label="Braucht Aufmerksamkeit">
          <div className="nx-product-section-heading">
            <h2><Zap aria-hidden="true" />Braucht Aufmerksamkeit <span>{attention.length}</span></h2>
            <button type="button" disabled={!navigate} onPointerEnter={() => prefetch?.('flux')} onFocus={() => prefetch?.('flux')} onClick={() => navigate?.('flux')}>Alle in Flux <ArrowRight size={16} aria-hidden="true" /></button>
          </div>
          {attention.length ? <ul className="nx-product-list">{attention.slice(0, 3).map(item =>
            <AttentionRow key={item.key} item={item} navigate={navigate} />
          )}</ul> : <p className="nx-product-empty">Keine weiteren Hinweise. Neue Aufgaben und Erinnerungen kannst du oben erfassen.</p>}
        </section>
      </>}
    </fieldset>
    <section className="nx-product-section-heading nx-product-widgets">
      <h2><LayoutGrid aria-hidden="true" />Deine Widgets</h2>
      <button type="button" disabled={busy} aria-pressed={editLayout} onClick={onEditLayout}><SlidersHorizontal size={16} aria-hidden="true" />{editLayout ? 'Layout fertig' : 'Anpassen'}</button>
    </section>
  </section>
}
