import React from 'react'

export function WorkspaceId({id, children}: {id:string, children?:React.ReactNode}) {
  return <details key={id} className="nxb-workspace-id">
    <summary>{children ?? <>Workspace-ID <bdi dir="ltr">…{id.slice(-8)}</bdi></>}</summary>
    <small>Vergleiche die vollständige Workspace-ID auf beiden Geräten.</small>
    <code dir="ltr">{id}</code>
  </details>
}
