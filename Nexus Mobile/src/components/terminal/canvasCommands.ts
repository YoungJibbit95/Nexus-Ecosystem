import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { CANVAS_MAGIC_HUB_TEMPLATES, type CanvasMagicTemplatePayload } from '@nexus/core/canvas/magicHubTemplates'
import type { Layout } from '../../views/canvas/boardModel'

type Action =
  | { kind: 'focus' }
  | { kind: 'layout'; mode: Layout }
  | { kind: 'template'; payload: CanvasMagicTemplatePayload }

const modes = new Map<string, Layout>([['mindmap','mindmap'], ['map','mindmap'], ['timeline','timeline'], ['time','timeline'], ['board','board'], ['kanban','board']])
const presets = new Map<string, CanvasMagicTemplatePayload['template']>([
  ['risk','risk-matrix'], ['matrix','risk-matrix'], ['decision','decision-flow'], ['flow','decision-flow'],
  ['brief','ai-project'], ['aiproject','ai-project'], ['projectbrief','ai-project'], ['ai','ai-project'],
  ['meeting','meeting-hub'], ['delivery','delivery-map'],
])

export function canvasAction(action: string, value: string, title: string): Action | null {
  if (action === 'focus' || action === 'fit') return { kind: 'focus' }
  if (action === 'layout') {
    const mode = modes.get(value || 'mindmap')
    return mode ? { kind: 'layout', mode } : null
  }
  if (action === 'template') {
    const template = presets.get(value) ?? (value || 'mindmap') as CanvasMagicTemplatePayload['template']
    if (Object.prototype.hasOwnProperty.call(CANVAS_MAGIC_HUB_TEMPLATES, template)) {
      return { kind: 'template', payload: {
        template, title: title || CANVAS_MAGIC_HUB_TEMPLATES[template].label, includeNotes: true, includeTasks: true,
        aiPrompt: template === 'ai-project' ? title : undefined,
      } }
    }
  }
  return null
}

// The surface may still be loading. Do not lose requests on the way to Canvas
// or let a queued edit cross a workspace restore or a switch to another board.
type Pending = { board: string; generation: number; time: number; action: Action }
const queue: Pending[] = []
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())
export function enqueueCanvasAction(board: string, action: Action) {
  queue.push({ board, action, generation: draftRegistry.getGeneration(), time: Date.now() })
  if (queue.length > 60) queue.shift()
  notify()
}
export function subscribeCanvasActions(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const nextCanvasAction = () => queue[0]
export function takeCanvasAction(request: Pending, board: string): Action | undefined {
  if (queue[0] !== request) return
  queue.shift()
  notify()
  if (request.board === board && request.generation === draftRegistry.getGeneration() && Date.now() - request.time < 12000) return request.action
}
