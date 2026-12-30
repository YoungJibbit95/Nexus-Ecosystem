import React from 'react'
import { createPortal } from 'react-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { TaskPreview, previewMarkdown } from '@nexus/core/planning/TaskPreview'
import { requestEntityNavigation } from '@nexus/core/planning/entityNavigation'
import type { EntityCatalog } from '@nexus/core/planning/entityLinks'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { usePlanning } from '../../store/planningStore'
import { openProductTarget } from '../../app/useProductNavigation'
import type { Navigate } from './ProductOverviewParts'

export default function ProjectTaskReader({id,close,navigate}:{id:string,close:()=>void,navigate?:Navigate}){
  const tasks=useApp(s=>s.tasks)
  const map=React.useMemo(()=>new Map(tasks.map(t=>[t.id,t])),[tasks])
  const folders=useApp(s=>s.folders)
  const reminders=useApp(s=>s.reminders)
  const notes=useApp(s=>s.notes)
  const canvases=useCanvas(s=>s.canvases)
  const planning=usePlanning()
  return createPortal(<TaskPreview id={id} tasks={map} folders={folders} planning={planning} reminders={reminders}
    catalog={{notes,canvases} as unknown as EntityCatalog}
    renderMarkdown={source=><ReactMarkdown remarkPlugins={[remarkGfm]} {...previewMarkdown}>{source}</ReactMarkdown>}
    onClose={close}
    onEdit={navigate?taskId=>openProductTarget({kind:'task',id:taskId},navigate):undefined}
    onOpen={navigate?ref=>{
      if(workspaceOperation.isActive())return
      if(ref.kind==='reminder')openProductTarget(ref,navigate)
      else if(requestEntityNavigation('main',ref))navigate(ref.kind==='note'?'notes':'canvas')
    }:undefined}/>,document.body)
}
