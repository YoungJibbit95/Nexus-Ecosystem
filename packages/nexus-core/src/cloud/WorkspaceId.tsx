import React from 'react'

export function WorkspaceId({id, name, children}: {id:string, name?:string, children?:React.ReactNode}) {
  return <details key={id} className="nxb-workspace-id">
    <summary>{children ?? <>{name ? 'Name und ID' : 'Workspace-ID'} <bdi dir="ltr">…{id.slice(-8)}</bdi></>}</summary>
    {name && <strong><bdi>{name}</bdi></strong>}
    <small>Vergleiche die vollständige Workspace-ID auf beiden Geräten.</small>
    <code dir="ltr">{id}</code>
  </details>
}
