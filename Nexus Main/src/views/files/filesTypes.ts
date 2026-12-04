import { FileText, Code2, CheckSquare, Bell, PenSquare } from 'lucide-react'

export type ItemType = 'note' | 'code' | 'task' | 'reminder' | 'canvas'

export interface FileItem {
  id: string
  title: string
  type: ItemType
  updated: string
  preview?: string
  folderId?: string | null
}

export const TYPE_META = {
  note: { icon: FileText, label: 'Notiz', destination: 'In Notizen öffnen' },
  code: { icon: Code2, label: 'Code', destination: 'In Code öffnen' },
  task: { icon: CheckSquare, label: 'Aufgabe', destination: 'Aufgabe öffnen' },
  reminder: { icon: Bell, label: 'Erinnerung', destination: 'Erinnerung öffnen' },
  canvas: { icon: PenSquare, label: 'Canvas', destination: 'In Canvas öffnen' },
}
