import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, FileDown, Focus, LayoutTemplate, Link2, Pencil, Plus, Redo2, Search, Undo2, X } from 'lucide-react'
import { loadCanvasUiPreferences, saveCanvasUiPreferences } from '@nexus/core/canvas'
import type { CanvasMagicHubQuickActionTemplate, CanvasMagicTemplatePayload } from '@nexus/core/canvas/magicHubTemplates'
import { useEntityNavigationTarget } from '@nexus/core/planning/entityNavigation'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { nextCanvasAction, subscribeCanvasActions, takeCanvasAction } from '../components/terminal/canvasCommands'
import { useActiveViewCommandScope, isViewCommandScopeActive } from '../app/ViewCommandScope'
import { useCanvas, flushCanvasPatches, type Canvas, type CanvasNode } from '../store/canvasStore'
import { MobileContextUsage } from './product/MobileContext'
import { NavigationNotice } from './product/MobileProductParts'
import { BoardStage } from './canvas/components/CanvasCanvasPrimitives'
import { CanvasInspector, localIds, type ChangeCanvas } from './canvas/components/CanvasInspector'
import { BoardImport, Boards, Navigator, Templates } from './canvas/components/BoardMenus'
import { boardHistory, fitNodes, layoutNodes, planningNodes, placeNode, type Layout } from './canvas/boardModel'
import { getWidgetPreset, WIDGET_TYPES, type MobileCanvasWidgetType } from './canvas/mobileCanvasConfig'
import { autoLinkCanvasWikiRefs, createCanvasMagicHubTemplate, createCanvasProjectTemplate, duplicateSelectedCanvasNode } from './canvas/mobileCanvasActions'
import './canvas/board.css'

const PREFS = 'nexus-mobile-canvas-ui-v2'
const TITLES = {
  list: 'Meine Canvases', add: 'Karte hinzufügen', tools: 'Werkzeuge',
  templates: 'Vorlagen', find: 'Karten finden', edit: 'Karte bearbeiten',
}
type Props = { setView?: (view: string) => void }

export function CanvasView({ setView }: Props = {}) {
  const canvas = useCanvas(s => s.getActiveCanvas())
  const generation = useSyncExternalStore(draftRegistry.subscribe, draftRegistry.getGeneration)
  return <Workspace key={generation + ':' + canvas?.id} generation={generation} canvas={canvas} setView={setView} />
}

function Workspace({ canvas, generation, setView }: Props & { canvas?: Canvas; generation: number }) {
  const active = useActiveViewCommandScope()
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  const enabled = active && operation.kind === 'idle'
  const stage = useRef<HTMLDivElement>(null)
  const context = useRef<HTMLDivElement>(null)
  const initialized = useRef(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [prefs, setPrefs] = useState(() => loadCanvasUiPreferences(PREFS, { showMiniMap: false }))
  const [sheet, show] = useState<keyof typeof TITLES | null>(null)
  const [selectedId, select] = useState<string>()
  const [connecting, connect] = useState(false)
  const [local, setLocal] = useState(false)
  const [notice, setNotice] = useState('')
  const [feedback, setFeedback] = useState('')
  const [trail, setTrail] = useState({ ids: [] as string[], at: -1 })
  const [history] = useState(boardHistory)
  const cards = useMemo(() => canvas ? planningNodes(canvas.nodes) : [], [canvas?.nodes])
  const selected = cards.find(n => n.id === selectedId)
  const nodes = useMemo(() => {
    if (!canvas) return []
    if (!local || !selected) return cards
    const ids = localIds(canvas, selected.id)
    return cards.filter(n => ids.has(n.id))
  }, [canvas, cards, local, selected])

  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect
      if (w && h) setSize({ w, h })
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { saveCanvasUiPreferences(PREFS, prefs) }, [prefs])
  useEffect(() => {
    if (!enabled) { show(null); connect(false) }
  }, [enabled])

  const fit = useCallback((items: CanvasNode[]) => {
    if (size.w && size.h) useCanvas.setState({ viewport: fitNodes(items, size) })
  }, [size])
  useEffect(() => {
    if (!initialized.current && enabled && size.w && size.h && canvas) {
      initialized.current = true
      fit(canvas.nodes)
    }
  }, [canvas, enabled, fit, size])

  const change: ChangeCanvas = (apply, group) => {
    if (!isViewCommandScopeActive(active) || generation !== draftRegistry.getGeneration()) return
    flushCanvasPatches()
    const state = useCanvas.getState()
    const before = state.getActiveCanvas()
    if (!before || before.id !== canvas?.id) return
    apply(state)
    flushCanvasPatches()
    const after = state.getActiveCanvas()
    if (after) history.record(before, after, group)
  }

  function restore(redo: boolean) {
    if (!enabled || generation !== draftRegistry.getGeneration()) return
    const current = useCanvas.getState().getActiveCanvas()
    if (!current) return
    const next = history.step(current, redo)
    if (!next) return
    useCanvas.setState(s => ({ canvases: s.canvases.map(c => c === current ? next : c) }))
    select(undefined)
    setLocal(false)
    connect(false)
    fit(next.nodes)
    show(null)
  }

  function visit(id: string) {
    select(id)
    setTrail(prev => {
      if (prev.ids[prev.at] === id) return prev
      const ids = [...prev.ids.slice(0, prev.at + 1), id].slice(-24)
      return { ids, at: ids.length - 1 }
    })
  }
  function focus(id: string, neighborhood = false, at?: number) {
    const current = useCanvas.getState().getActiveCanvas()
    const node = current?.nodes.find(n => n.id === id)
    if (!current || !node) return
    setLocal(neighborhood)
    if (at == null) visit(id)
    else { select(id); setTrail({ ...trail, at }) }
    const ids = localIds(current, id)
    fit(neighborhood ? current.nodes.filter(n => ids.has(n.id)) : [node])
    show(null)
    connect(false)
  }

  function openTarget(boardId: string, id?: string) {
    const state = useCanvas.getState()
    const boards = state.canvases.filter(c => c.id === boardId)
    if (boards.length !== 1 || (id && boards[0].nodes.filter(n => n.id === id).length !== 1)) {
      setNotice('Das verknüpfte Ziel fehlt oder ist nicht eindeutig. Die Referenz bleibt erhalten.')
      return true
    }
    if (canvas?.id !== boardId) { state.setActiveCanvas(boardId); return false }
    const bounds = stage.current?.getBoundingClientRect()
    if (!bounds?.width || !bounds.height || Math.abs(bounds.width - size.w) > 1 || Math.abs(bounds.height - size.h) > 1) return false
    if (selectedId !== id || sheet) { select(id); show(null); return false }
    setNotice('')
    setLocal(false)
    connect(false)
    if (id) focus(id)
    else fit(canvas.nodes)
    context.current?.focus({ preventScroll: true })
    return true
  }
  const nodeMessage = useEntityNavigationTarget('mobile', 'canvas-node', ref => openTarget(ref.canvasId, ref.id), active)
  const boardMessage = useEntityNavigationTarget('mobile', 'canvas', ref => openTarget(ref.id), active)

  function add(type: MobileCanvasWidgetType, quick?: CanvasMagicHubQuickActionTemplate) {
    if (!canvas) return
    let created: CanvasNode | undefined
    change(s => {
      const view = s.viewport
      const center = quick && selected
        ? { x: selected.x + selected.width + 220, y: selected.y + quick.yOffset + 100 }
        : { x: (size.w / 2 - view.panX) / view.zoom, y: (size.h / 2 - view.panY) / view.zoom }
      s.addNode(type === 'sticky' ? 'text' : type)
      const list = s.getActiveCanvas()!.nodes
      const node = list[list.length - 1]
      const extra = quick ? {
        color: quick.color, content: quick.content, title: quick.title,
        pm: { ...node.pm, status: quick.status, priority: quick.priority, progress: quick.progress },
      } : type === 'sticky' ? { color: '#FFCC00', title: 'Haftnotiz' } : { title: getWidgetPreset(type).label }
      s.updateNode(node.id, { ...placeNode(node, canvas.nodes, center), ...extra })
      if (quick && selected) s.addConnection(selected.id, node.id)
      created = node
    })
    if (created) { focus(created.id); show('edit') }
  }

  function insert(payload?: CanvasMagicTemplatePayload) {
    change(s => {
      const options = {
        canvas, viewport: s.viewport, canvasSize: size, setSelectedNodeId: (id: string | null) => id && visit(id),
        fitView: () => { flushCanvasPatches(); fit(s.getActiveCanvas()!.nodes) },
      }
      if (payload) createCanvasMagicHubTemplate({ ...options, payload })
      else createCanvasProjectTemplate(options)
    })
    setLocal(false)
    show(null)
  }

  function tap(id?: string) {
    if (!id) {
      if (!connecting) { select(undefined); setLocal(false) }
      return
    }
    if (connecting && selected && canvas) {
      if (id === selected.id) return
      change(s => s.addConnection(selected.id, id))
      const changed = canvas.connections.length !== useCanvas.getState().getActiveCanvas()?.connections.length
      setFeedback(changed ? 'Karten verbunden.' : 'Diese Verbindung besteht bereits.')
      connect(false)
    } else if (id === selectedId) show('edit')
    else visit(id)
  }
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(''), 2600)
    return () => clearTimeout(timer)
  }, [feedback])

  useEffect(() => {
    if (!enabled || sheet || !canvas) return
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || workspaceOperation.isActive() || document.querySelector('dialog[open]')) return
      if ((event.target as Element)?.closest?.('input,select,textarea,[contenteditable=true]')) return
      const k = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (k === 'z' || k === 'y') restore(k === 'y' || event.shiftKey)
        else if (k === '0') fit(nodes)
        else if (k === 'm') show('templates')
        else return
      } else if (k === 'escape') {
        connect(false); select(undefined); setLocal(false)
      } else if (k === 'delete' && selected) {
        change(s => s.deleteNode(selected.id))
        select(undefined); setLocal(false); connect(false)
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  function importBoard(board: Canvas) {
    if (!isViewCommandScopeActive(active) || workspaceOperation.isActive() || generation !== draftRegistry.getGeneration()) return
    flushCanvasPatches()
    useCanvas.setState(state => ({
      canvases: [board, ...state.canvases], activeCanvasId: board.id,
      viewport: { panX: 0, panY: 0, zoom: 1 },
    }))
  }

  const pending = useSyncExternalStore(subscribeCanvasActions, nextCanvasAction)
  useEffect(() => {
    if (!pending || !enabled || !canvas || !size.w || !size.h) return
    const action = takeCanvasAction(pending, canvas.id)
    if (!action) return
    if (action.kind === 'template') insert(action.payload)
    if (action.kind === 'layout') layout(action.mode)
    if (action.kind === 'focus') { setLocal(false); fit(canvas.nodes); show(null) }
  })

  const message = <NavigationNotice message={nodeMessage || boardMessage || notice} />
  if (!canvas) return <div className="cb cb-empty-board">{message}<strong>Canvas</strong>
    <button className="cb-primary" onClick={() => useCanvas.getState().addCanvas()}><Plus size={19} />Neues Canvas</button>
    <BoardImport confirm={importBoard} />
  </div>

  function layout(mode: Layout) {
    change(s => {
      const board = s.getActiveCanvas()!
      const arranged = layoutNodes(board.nodes, mode, selected?.id)
      useCanvas.setState(state => ({
        canvases: state.canvases.map(b => b !== board ? b : { ...b, updated: new Date().toISOString(), nodes: arranged }),
      }))
      fit(arranged)
    })
    setLocal(false)
    setPrefs({ ...prefs, layoutMode: mode })
    show(null)
  }

  return <div className="cb nx-mobile-view-screen nx-mobile-canvas-root">
    {message}
    <header className="cb-bar">
      <button className="cb-fill" onClick={() => show('list')} aria-label={`Canvas wechseln: ${canvas.name}`}>
        <span className="nt-board-title">
          <span><strong className="cb-name">{canvas.name || 'Ohne Titel'}</strong><ChevronDown size={17}/></span>
          <small>Canvas · {nodes.length} {nodes.length === 1 ? 'Karte' : 'Karten'}</small>
        </span>
      </button>
      <button aria-label="Karten finden" onClick={() => show('find')}><Search size={20} /></button>
      <button title="Projekt Panel" aria-label={selected ? 'Karte bearbeiten' : 'Projektübersicht'} onClick={() => show(selected ? 'edit' : 'find')}><Pencil size={19} /></button>
      <button aria-label="Canvas-Werkzeuge" onClick={() => show('tools')}><Ellipsis size={22} /></button>
    </header>
    <div className="cb-context" ref={context} tabIndex={-1} aria-label={`Kontext: ${selected?.title || canvas.name}`}>
      <MobileContextUsage hideEmpty target={selected ? { kind: 'canvas-node', canvasId: canvas.id, id: selected.id } : { kind: 'canvas', id: canvas.id }} navigate={setView} />
    </div>
    <BoardStage
      historyControls={<div>
          <button disabled={!history.can(canvas, false)} aria-label="Rückgängig" onClick={() => restore(false)}><Undo2 size={19}/></button>
          <button disabled={!history.can(canvas, true)} aria-label="Wiederholen" onClick={() => restore(true)}><Redo2 size={19}/></button>
        </div>}
      templates={<button aria-label="Vorlagen" onClick={() => show('templates')}><LayoutTemplate size={18}/><span>Vorlagen</span></button>}
      canvas={canvas} nodes={nodes} selected={selected} size={size} stage={stage} prefs={prefs}
      onMove={(id, point) => change(s => s.moveNode(id, point.x, point.y))}
      onTap={tap} onFit={() => fit(nodes)} onAdd={() => show('add')} active={enabled && !sheet} connecting={connecting} />
    {feedback && <span className="cb-feedback" role="status">{feedback}</span>}
    <div className="cb-bar cb-foot">
      {connecting ? <>
        <span className="cb-fill" role="status">Zielkarte antippen</span>
        <button onClick={() => connect(false)}>Abbrechen</button>
      </> : selected ? <>
        <button aria-label="Auswahl aufheben" onClick={() => tap()}><X size={18} /></button>
        <button className="cb-fill" aria-label={`Bearbeiten: ${selected.title}`} onClick={() => show('edit')}><Pencil size={16} /><span className="cb-name">Bearbeiten</span></button>
        <button aria-label="Karte verbinden" disabled={canvas.nodes.length < 2} onClick={() => { setLocal(false); connect(true) }}><Link2 size={19} /></button>
        <button aria-label="Fokus umschalten" aria-pressed={local} onClick={() => local ? (setLocal(false), fit(canvas.nodes)) : focus(selected.id, true)}><Focus size={19} /></button>
      </> : <button className="cb-fill" onClick={() => fit(nodes)} disabled={!nodes.length}>
        <Focus size={18}/>Alle Karten einpassen
      </button>}
      {!connecting && <button className="cb-primary" aria-label="Karte hinzufügen" onClick={() => show('add')}><Plus size={22} /></button>}
    </div>

    <MobileSheet key={sheet || 'none'} open={!!sheet} title={sheet ? TITLES[sheet] : ''} onClose={() => show(null)}>
      <div className="cb cb-stack">
        {sheet === 'list' && <Boards board={canvas} change={change} importBoard={importBoard}
          create={() => useCanvas.getState().addCanvas()}
          select={id => { if (id !== canvas.id) useCanvas.getState().setActiveCanvas(id); show(null) }} />}
        {sheet === 'add' && <>
          <button className="cb-primary" onClick={() => show('templates')}><LayoutTemplate size={18} />Aus Vorlage erstellen</button>
          <div className="cb-grid cb-palette">{WIDGET_TYPES.map(({ type, icon: Icon, label, accent }) =>
            <button key={type} onClick={() => add(type)}><Icon color={accent} size={19} />{label}</button>)}</div>
        </>}
        {sheet === 'templates' && <Templates submit={insert} />}
        {sheet === 'find' && <Navigator nodes={cards} focus={focus} change={change} trail={trail.ids} clear={() => setTrail({ ids: [], at: -1 })} />}
        {sheet === 'edit' && selected && <CanvasInspector key={selected.id} canvas={canvas} node={selected} change={change}
          navigate={setView} onFocus={focus} onQuickAdd={action => add(action.nodeType, action)}
          onConnect={() => { setLocal(false); connect(true); show(null) }}
          onDuplicate={() => {
            change(() => duplicateSelectedCanvasNode(selected.id, id => id && visit(id)))
            const list = useCanvas.getState().getActiveCanvas()!.nodes
            focus(list[list.length - 1].id)
          }}
          onDelete={() => { change(s => s.deleteNode(selected.id)); tap(); show(null) }} />}
        {sheet === 'tools' && <>
          <div className="cb-grid">
            <button disabled={!history.can(canvas, false)} onClick={() => restore(false)}><Undo2 size={16} />Rückgängig</button>
            <button disabled={!history.can(canvas, true)} onClick={() => restore(true)}><Redo2 size={16} />Wiederholen</button>
            {([-1, 1] as const).map(delta => {
              const index = trail.at + delta, id = trail.ids[index]
              return <button key={delta} disabled={!canvas.nodes.some(n => n.id === id)} onClick={() => focus(id, false, index)}>
                {delta < 0 ? <><ChevronLeft size={17} />Zurück</> : <>Weiter<ChevronRight size={17} /></>}
              </button>
            })}
          </div>
          <label>Raster<select value={prefs.gridMode} onChange={e => setPrefs({ ...prefs, gridMode: e.target.value as typeof prefs.gridMode })}>
            <option value="dots">Punkte</option><option value="lines">Linien</option><option value="none">Keins</option>
          </select></label>
          <label className="cb-row"><input type="checkbox" checked={prefs.snapToGrid} onChange={e => setPrefs({ ...prefs, snapToGrid: e.target.checked })} />Am Raster ausrichten</label>
          <label className="cb-row"><input type="checkbox" checked={prefs.showMiniMap} onChange={e => setPrefs({ ...prefs, showMiniMap: e.target.checked })} />Minikarte anzeigen</label>
          <button onClick={() => { useCanvas.getState().resetViewport(); show(null) }}>Zurück zum Ursprung · 100 %</button>
          <label>Automatisch anordnen<select value={prefs.layoutMode} onChange={e => setPrefs({ ...prefs, layoutMode: e.target.value as Layout })}>
            <option value="mindmap">Mindmap um Auswahl</option><option value="board">Spalten nach Status</option><option value="timeline">Zeitachse nach Fälligkeit</option>
          </select></label>
          <button disabled={canvas.nodes.length < 2} onClick={() => layout(prefs.layoutMode)}>Alle Karten anordnen</button>
          <button onClick={() => {
            change(autoLinkCanvasWikiRefs)
            const added = useCanvas.getState().getActiveCanvas()!.connections.length - canvas.connections.length
            setFeedback(added ? `${added} neue Verbindungen` : 'Keine neuen eindeutigen Verweise.')
            show(null)
          }}>[[Wiki-Verweise]] verbinden</button>
          <button onClick={() => show('list')}><FileDown size={17} />Import und Export</button>
          <small>Karte antippen und ziehen. Noch einmal tippen zum Bearbeiten. Mit zwei Fingern zoomen.</small>
        </>}
      </div>
    </MobileSheet>
  </div>
}
