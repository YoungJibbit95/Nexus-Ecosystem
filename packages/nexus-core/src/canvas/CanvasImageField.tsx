import React, { useId, useState } from 'react'
import { isSyncableCanvasImage } from '../cloud/canvasImage'
import { editCanvasImage } from './canvasImageInput'

type Props = {
  content: string
  change: (content: string) => void
  limit?: number
  style?: React.CSSProperties
}

const action: React.CSSProperties = {
  font: 'inherit', fontSize: 13, minHeight: 44, padding: '6px 10px', cursor: 'pointer',
  color: 'inherit', background: 'transparent', border: '1px solid currentColor', borderRadius: 9,
}

export function CanvasImageField({ content, change, limit, style }: Props) {
  const hint = useId()
  const [draft, setDraft] = useState<ReturnType<typeof editCanvasImage>>()
  const value = draft?.value ?? content
  const stale = draft && draft.original !== content
  const blocked = !isSyncableCanvasImage(content)
  const kind = draft?.kind

  return <>
    <div id={hint} role="status" style={{
      fontSize: 13, lineHeight: 1.45, fontWeight: 400, marginBlock: 6,
      paddingInlineStart: 10, borderInlineStart: '3px solid ' + (draft || blocked ? '#f5a623' : '#27badd'),
    }}>
      {blocked && <><strong>Board-Sync blockiert.</strong> Diese Karte enthält eine lokale Bildquelle. </>}
      {stale ? 'Die gespeicherte Bildquelle hat sich geändert. Verwirf den Entwurf, um die aktuelle Quelle zu sehen.' :
        draft ? <><strong>Entwurf nicht gespeichert.</strong> {kind === 'local'
          ? 'Die lokale Übernahme lädt das Bild von der Website und blockiert den Cloud-Abgleich des gesamten Boards. '
          : kind === 'too-long' ? 'Diese Bildquelle ist zu lang. Verkleinere das Bild. ' : 'Ungültige Bildquelle. '}</> :
        !content && 'Weblinks sind nur lokal nutzbar und blockieren den Abgleich des gesamten Boards. '}
      {!stale && (content && !blocked && !draft ? 'Bild eingebettet. Diese Quelle ist für den Cloud-Abgleich geeignet.' :
        'Für den Abgleich ein PNG, JPEG, GIF oder WebP als Base64-Daten-URL einfügen oder das Feld leer lassen.')}
    </div>
    <textarea aria-label="Bildquelle" aria-describedby={hint} value={value}
      readOnly={stale} spellCheck={false} autoCapitalize="none" autoCorrect="off"
      rows={2} style={style} placeholder="data:image/png;base64,…"
      onChange={event => {
        if (!stale) setDraft(editCanvasImage(content, event.currentTarget.value, change, limit))
      }} />
    {draft && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
      <button type="button" style={action} onClick={() => setDraft(undefined)}>Verwerfen</button>
      {kind === 'local' && !stale && <button type="button" style={action} onClick={() => {
        change(draft.value)
        setDraft(undefined)
      }}>Link lokal übernehmen</button>}
    </div>}
  </>
}
