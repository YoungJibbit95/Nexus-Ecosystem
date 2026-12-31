import React from 'react'
import { isSyncableCanvasImage } from '../cloud/canvasImage'

export function CanvasImageHint({ id, content }: { id: string, content: string }) {
  const blocked = !isSyncableCanvasImage(content)
  return <div id={id} role="status" style={{
    fontSize: 13, lineHeight: 1.45, fontWeight: 400, marginBlock: 6,
    paddingInlineStart: 10, borderInlineStart: '3px solid ' + (blocked ? '#f5a623' : '#27badd'),
  }}>
    {blocked ? <><strong>Board-Sync blockiert.</strong> Diese Quelle bleibt lokal. </> :
      !content && <>Eine Webadresse blockiert den Cloud-Abgleich des gesamten Boards. </>}
    {content && !blocked ? 'Bild eingebettet. Diese Quelle ist für den Cloud-Abgleich geeignet.' :
      'Für den Abgleich ein PNG, JPEG, GIF oder WebP als Base64-Daten-URL einfügen oder das Feld leer lassen.'}
  </div>
}
