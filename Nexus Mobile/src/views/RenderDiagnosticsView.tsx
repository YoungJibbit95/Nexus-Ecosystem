import React from 'react'
import { Activity, ChevronRight, LayoutPanelTop } from 'lucide-react'
import { RenderDiagnosticsPanel } from '../components/render/RenderDiagnosticsPanel'
import { ToolbarPreviewMatrix } from '../components/render/ToolbarPreviewMatrix'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'

export function RenderDiagnosticsView() {
  const [preview, setPreview] = React.useState(false)
  return <section className="nt-diagnosis nx-mobile-scroll-root" aria-label="Diagnose">
    <MobileViewHeader title="Diagnose" subtitle="Darstellung · Laufzeit" right={<Activity size={26} aria-hidden />} />
    <div className="nt-readout">
      <RenderDiagnosticsPanel>
        <button type="button" className="ns-row" aria-haspopup="dialog" onClick={() => setPreview(true)}>
          <LayoutPanelTop size={19}/><span>Werkzeugleiste ansehen</span><ChevronRight className="ns-next" size={18}/>
        </button>
      </RenderDiagnosticsPanel>
    </div>
    <MobileSheet open={preview} onClose={() => setPreview(false)} title="Werkzeugleiste" mode="bottom">
      <div style={{ height: '70dvh', padding: 10 }}><ToolbarPreviewMatrix /></div>
    </MobileSheet>
  </section>
}
