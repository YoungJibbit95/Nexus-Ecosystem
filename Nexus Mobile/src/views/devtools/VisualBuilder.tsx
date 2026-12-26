import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignJustify,
  Check,
  Copy,
  Image as ImageIcon,
  Layout,
  MousePointer2,
  Square,
  Trash2,
  Type,
  Wand2,
} from 'lucide-react'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { useMobile } from '../../lib/useMobile'
import { useTheme } from '../../store/themeStore'
import { hexToRgb } from '../../lib/utils'
import {
  InspectorRow,
  NumberInput,
  renderBuilderElementContent,
} from './visualBuilderParts'
type BuilderElementType = 'section' | 'card' | 'button' | 'text' | 'input' | 'image'
type BuilderElement = {
  id: string
  type: BuilderElementType
  label: string
  x: number
  y: number
  width: number
  height: number
  radius: number
  padding: number
  fontSize: number
  weight: number
  bg: string
  fg: string
  border: string
  align: 'left' | 'center' | 'right'
}
type BuilderPayload = {
  html: string
  css: string
}
type VisualBuilderProps = {
  onApplyToCode: (payload: BuilderPayload) => void
}
const BUILDER_CANVAS_WIDTH = 1600
const BUILDER_CANVAS_HEIGHT = 960
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const snap = (value: number, step = 4) => Math.round(value / step) * step
const elementBase = (
  type: BuilderElementType,
  id: string,
  index: number,
  accent: string,
  accent2: string,
): BuilderElement => {
  const offsetX = 90 + (index % 4) * 290
  const offsetY = 90 + Math.floor(index / 4) * 200
  if (type === 'section') {
    return {
      id,
      type,
      label: 'Section',
      x: offsetX,
      y: offsetY,
      width: 520,
      height: 240,
      radius: 24,
      padding: 24,
      fontSize: 18,
      weight: 700,
      bg: `linear-gradient(135deg, ${accent}22, ${accent2}20)`,
      fg: '#f8fafc',
      border: 'rgba(255,255,255,0.16)',
      align: 'left',
    }
  }
  if (type === 'card') {
    return {
      id,
      type,
      label: 'Feature Card',
      x: offsetX,
      y: offsetY,
      width: 280,
      height: 180,
      radius: 18,
      padding: 16,
      fontSize: 15,
      weight: 600,
      bg: 'rgba(255,255,255,0.08)',
      fg: '#f8fafc',
      border: 'rgba(255,255,255,0.2)',
      align: 'left',
    }
  }
  if (type === 'button') {
    return {
      id,
      type,
      label: 'Call To Action',
      x: offsetX,
      y: offsetY,
      width: 210,
      height: 56,
      radius: 12,
      padding: 14,
      fontSize: 14,
      weight: 700,
      bg: `linear-gradient(135deg, ${accent}, ${accent2})`,
      fg: '#ffffff',
      border: 'rgba(255,255,255,0.2)',
      align: 'center',
    }
  }
  if (type === 'text') {
    return {
      id,
      type,
      label: 'Hero Title',
      x: offsetX,
      y: offsetY,
      width: 420,
      height: 100,
      radius: 12,
      padding: 10,
      fontSize: 40,
      weight: 800,
      bg: 'transparent',
      fg: '#f8fafc',
      border: 'rgba(255,255,255,0.0)',
      align: 'left',
    }
  }
  if (type === 'input') {
    return {
      id,
      type,
      label: 'Email address',
      x: offsetX,
      y: offsetY,
      width: 290,
      height: 54,
      radius: 12,
      padding: 12,
      fontSize: 14,
      weight: 500,
      bg: 'rgba(255,255,255,0.06)',
      fg: '#f8fafc',
      border: 'rgba(255,255,255,0.2)',
      align: 'left',
    }
  }
  return {
    id,
    type,
    label: 'Image Placeholder',
    x: offsetX,
    y: offsetY,
    width: 320,
    height: 220,
    radius: 16,
    padding: 12,
    fontSize: 14,
    weight: 600,
    bg: 'linear-gradient(135deg, rgba(255,255,255,0.14), rgba(255,255,255,0.04))',
    fg: '#dbeafe',
    border: 'rgba(255,255,255,0.22)',
    align: 'center',
  }
}
const makeId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const escapeHtml = (value: string) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
function toMarkup(elements: BuilderElement[]): BuilderPayload {
  const sorted = [...elements].sort((a, b) => a.y - b.y || a.x - b.x)
  const html: string[] = []
  const css: string[] = []
  html.push('<main class="nexus-builder-root">')
  sorted.forEach((element) => {
    const cls = `vb-${element.id}`
    if (element.type === 'button') {
      html.push(`  <button class="nexus-builder-item ${cls}">${escapeHtml(element.label)}</button>`)
      return
    }
    if (element.type === 'input') {
      html.push(`  <label class="nexus-builder-item ${cls}" aria-label="${escapeHtml(element.label)}">${escapeHtml(element.label)}</label>`)
      return
    }
    if (element.type === 'image') {
      html.push(`  <figure class="nexus-builder-item ${cls}" aria-label="${escapeHtml(element.label)}">`)
      html.push('    <span aria-hidden="true">Image</span>')
      html.push('  </figure>')
      return
    }
    html.push(`  <div class="nexus-builder-item ${cls}">${escapeHtml(element.label)}</div>`)
  })
  html.push('</main>')
  css.push(':root { color-scheme: dark; }')
  css.push('body { margin: 0; min-height: 100vh; background: radial-gradient(circle at 10% 10%, #111827, #020617 55%); color: #f8fafc; font-family: "SF Pro Display", "Inter", sans-serif; }')
  css.push('.nexus-builder-root { position: relative; width: 100%; max-width: 1600px; min-height: 920px; margin: 0 auto; }')
  css.push('.nexus-builder-item { position: absolute; box-sizing: border-box; display: flex; align-items: center; justify-content: center; }')
  sorted.forEach((element) => {
    const cls = `.vb-${element.id}`
    css.push(
      `${cls} {` +
        ` left:${Math.round(element.x)}px;` +
        ` top:${Math.round(element.y)}px;` +
        ` width:${Math.round(element.width)}px;` +
        ` height:${Math.round(element.height)}px;` +
        ` padding:${Math.round(element.padding)}px;` +
        ` border-radius:${Math.round(element.radius)}px;` +
        ` border:1px solid ${element.border};` +
        ` background:${element.bg};` +
        ` color:${element.fg};` +
        ` font-size:${Math.round(element.fontSize)}px;` +
        ` font-weight:${Math.round(element.weight)};` +
        ` text-align:${element.align};` +
        ` justify-content:${element.align === 'left' ? 'flex-start' : element.align === 'right' ? 'flex-end' : 'center'};` +
        `}`
    )
    if (element.type === 'button') {
      css.push(`${cls} { cursor: pointer; transition: transform .18s ease, box-shadow .18s ease; }`)
      css.push(`${cls}:hover { transform: translateY(-1px); box-shadow: 0 12px 26px rgba(2, 6, 23, 0.45); }`)
    }
  })
  return {
    html: html.join('\n'),
    css: css.join('\n'),
  }
}
function ToolPanel({ mobile, title, open, onClose, width, children }: {
  mobile: boolean; title: string; open: boolean; onClose: () => void; width: number; children: React.ReactNode
}) {
  if (mobile) return <MobileSheet open={open} title={title} onClose={onClose}><div className="nd-visual-pane">{children}</div></MobileSheet>
  return <div style={{ width, flexShrink: 0, padding: 12, overflowY: 'auto' }}>
    <h3>{title}</h3>{children}
  </div>
}

export function VisualBuilder({ onApplyToCode }: VisualBuilderProps) {
  const { isMobile, screenW, screenH } = useMobile()
  const scale = isMobile ? Math.min(1, screenW / 480, screenH / 570) : 1
  const [panel, setPanel] = useState<'palette' | 'inspector' | null>(null)
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const [elements, setElements] = useState<BuilderElement[]>(() => [
    elementBase('section', makeId('section'), 0, t.accent, t.accent2),
    elementBase('text', makeId('text'), 1, t.accent, t.accent2),
    elementBase('button', makeId('button'), 2, t.accent, t.accent2),
    elementBase('card', makeId('card'), 3, t.accent, t.accent2),
  ])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [copiedState, setCopiedState] = useState<'none' | 'code' | 'css'>('none')
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragMeta = useRef<{
    id: string
    pointerId: number
    offsetX: number
    offsetY: number
  } | null>(null)
  const frameRef = useRef(0)
  const pendingRef = useRef<{ id: string; x: number; y: number } | null>(null)
  const elementsRef = useRef(elements)
  useEffect(() => {
    elementsRef.current = elements
  }, [elements])
  const selected = useMemo(
    () => elements.find((element) => element.id === selectedId) ?? null,
    [elements, selectedId],
  )
  const syncCopiedState = useCallback((next: 'code' | 'css') => {
    setCopiedState(next)
    window.setTimeout(() => setCopiedState('none'), 1500)
  }, [])
  const patchSelected = useCallback((patch: Partial<BuilderElement>) => {
    if (!selectedId) return
    setElements((prev) =>
      prev.map((item) => (item.id === selectedId ? { ...item, ...patch } : item)),
    )
  }, [selectedId])
  const addElement = useCallback((type: BuilderElementType) => {
    const id = makeId(type)
    setElements((prev) => [...prev, elementBase(type, id, prev.length, t.accent, t.accent2)])
    setSelectedId(id)
    setPanel(null)
  }, [t.accent, t.accent2])
  const removeSelected = useCallback(() => {
    if (!selectedId) return
    setElements((prev) => prev.filter((item) => item.id !== selectedId))
    setSelectedId(null)
  }, [selectedId])
  const duplicateSelected = useCallback(() => {
    if (!selected) return
    const duplicate: BuilderElement = {
      ...selected,
      id: makeId(selected.type),
      x: snap(selected.x + 44),
      y: snap(selected.y + 44),
      label: `${selected.label} Copy`,
    }
    setElements((prev) => [...prev, duplicate])
    setSelectedId(duplicate.id)
    setPanel(null)
  }, [selected])
  const autoLayout = useCallback(() => {
    setPanel(null)
    const gap = 34
    const columns = 3
    let x = 80
    let y = 80
    let col = 0
    let rowHeight = 0
    setElements((prev) =>
      prev.map((item) => {
        const next = { ...item, x, y }
        rowHeight = Math.max(rowHeight, item.height)
        col += 1
        x += item.width + gap
        if (col >= columns) {
          col = 0
          x = 80
          y += rowHeight + gap
          rowHeight = 0
        }
        return next
      }),
    )
  }, [])
  const applyToCode = useCallback(() => {
    const payload = toMarkup(elements)
    setPanel(null)
    onApplyToCode(payload)
    syncCopiedState('code')
  }, [elements, onApplyToCode, syncCopiedState])
  const copyCss = useCallback(async () => {
    const payload = toMarkup(elements)
    if (await writeClipboardTextSafely(payload.css)) syncCopiedState('css')
  }, [elements, syncCopiedState])
  const flushDrag = useCallback(() => {
    frameRef.current = 0
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    setElements((prev) =>
      prev.map((item) =>
        item.id === pending.id ? { ...item, x: pending.x, y: pending.y } : item,
      ),
    )
  }, [])
  const beginDrag = (event: React.PointerEvent<HTMLDivElement>, element: BuilderElement) => {
    if (event.button !== 0 || !event.isPrimary || !canvasRef.current) return
    // A first touch selects the element, allowing the rest of the board to scroll.
    if (event.pointerType === 'touch' && element.id !== selectedId) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = canvasRef.current.getBoundingClientRect()
    dragMeta.current = {
      id: element.id, pointerId: event.pointerId,
      offsetX: (event.clientX - rect.left) / scale - element.x, offsetY: (event.clientY - rect.top) / scale - element.y,
    }
    setSelectedId(element.id)
  }
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const meta = dragMeta.current
    const canvas = canvasRef.current
    if (!meta || meta.pointerId !== event.pointerId || !canvas) return
    const source = elementsRef.current.find(item => item.id === meta.id)
    if (!source) return
    const rect = canvas.getBoundingClientRect()
    pendingRef.current = {
      id: meta.id,
      x: clamp(snap((event.clientX - rect.left) / scale - meta.offsetX), 0, BUILDER_CANVAS_WIDTH - source.width),
      y: clamp(snap((event.clientY - rect.top) / scale - meta.offsetY), 0, BUILDER_CANVAS_HEIGHT - source.height),
    }
    if (!frameRef.current) frameRef.current = requestAnimationFrame(flushDrag)
  }
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragMeta.current?.pointerId !== event.pointerId) return
    dragMeta.current = null
    if (frameRef.current) cancelAnimationFrame(frameRef.current)
    flushDrag()
  }
  useEffect(() => {
    if (!selectedId || panel || !isMobile) return
    canvasRef.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedId, panel, isMobile])
  useEffect(() => () => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current)
  }, [])
  const palette: Array<{ type: BuilderElementType; label: string; icon: any }> = [
    { type: 'section', label: 'Section', icon: Layout },
    { type: 'card', label: 'Card', icon: Square },
    { type: 'button', label: 'Button', icon: MousePointer2 },
    { type: 'text', label: 'Text', icon: Type },
    { type: 'input', label: 'Input', icon: AlignJustify },
    { type: 'image', label: 'Image', icon: ImageIcon },
  ]
  return (
    <div className="nd-visual" data-mobile={isMobile}>
      {isMobile && <div className="nd-visual-bar">
        <button onClick={() => setPanel('palette')}>Palette</button>
        <select aria-label="Element auswählen" value={selectedId ?? ''} onChange={event => setSelectedId(event.target.value || null)}>
          <option value="">Element</option>
          {elements.map((item, index) => <option value={item.id} key={item.id}>{index + 1} · {item.label || item.type}</option>)}
        </select>
        <button disabled={!selected} onClick={() => setPanel('inspector')}>Details</button>
      </div>}
      <ToolPanel width={210} mobile={isMobile} title="Palette" open={panel === 'palette'} onClose={() => setPanel(null)}>
        {isMobile && <p>Tippe auf ein Element, um es zu verschieben. Wähle „Details“ für Größe, Text und Farbe.</p>}
        <div style={{ display: 'grid', gap: 6 }}>
          {palette.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.type}
                onClick={() => addElement(item.type)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 10px',
                  borderRadius: 9,
                  border: `1px solid rgba(${rgb},0.2)`,
                  background: `rgba(${rgb},0.08)`,
                  color: t.accent,
                  cursor: 'pointer',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                <Icon size={14} />
                {item.label}
              </button>
            )
          })}
        </div>
        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '12px 0' }} />
        <div style={{ display: 'grid', gap: 6 }}>
          <button
            onClick={autoLayout}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(255,255,255,0.04)',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 650,
            }}
          >
            Auto Layout
          </button>
          <button
            onClick={duplicateSelected}
            disabled={!selected}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: `1px solid ${selected ? `rgba(${rgb},0.3)` : 'rgba(255,255,255,0.1)'}`,
              background: selected ? `rgba(${rgb},0.1)` : 'rgba(255,255,255,0.04)',
              color: selected ? t.accent : 'rgba(255,255,255,0.5)',
              cursor: selected ? 'pointer' : 'not-allowed',
              fontSize: 11,
              fontWeight: 650,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Copy size={12} />
            Duplicate
          </button>
          <button
            onClick={removeSelected}
            disabled={!selected}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: `1px solid ${selected ? 'rgba(255,69,58,0.34)' : 'rgba(255,255,255,0.1)'}`,
              background: selected ? 'rgba(255,69,58,0.12)' : 'rgba(255,255,255,0.04)',
              color: selected ? '#ff7b72' : 'rgba(255,255,255,0.5)',
              cursor: selected ? 'pointer' : 'not-allowed',
              fontSize: 11,
              fontWeight: 650,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Trash2 size={12} />
            Delete
          </button>
        </div>
        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '12px 0' }} />
        <div style={{ display: 'grid', gap: 6 }}>
          <button
            onClick={applyToCode}
            style={{
              padding: '10px 10px',
              borderRadius: 9,
              border: `1px solid rgba(${rgb},0.32)`,
              background: `linear-gradient(135deg, rgba(${rgb},0.18), rgba(${rgb},0.08))`,
              color: t.accent,
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {copiedState === 'code' ? <Check size={12} /> : <Wand2 size={12} />}
            Sync to Code
          </button>
          <button
            onClick={copyCss}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'rgba(255,255,255,0.04)',
              color: copiedState === 'css' ? t.accent : 'inherit',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 650,
            }}
          >
            {copiedState === 'css' ? 'CSS Copied' : 'Copy CSS'}
          </button>
        </div>
      </ToolPanel>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          padding: 10,
          overflow: 'auto',
          background: 'rgba(0,0,0,0.2)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ width: BUILDER_CANVAS_WIDTH * scale, height: BUILDER_CANVAS_HEIGHT * scale, overflow: 'hidden' }}>
        <div
          ref={canvasRef}
          style={{
            position: 'relative',
            transformOrigin: 'top left',
            transform: 'scale(' + scale + ')',
            width: BUILDER_CANVAS_WIDTH,
            height: BUILDER_CANVAS_HEIGHT,
            borderRadius: 14,
            border: '1px solid rgba(255,255,255,0.1)',
            background:
              'radial-gradient(circle at 0 0, rgba(255,255,255,0.08) 0, transparent 42%), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), #020617',
            backgroundSize: 'auto, 24px 24px, 24px 24px, auto',
            overflow: 'hidden',
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedId(null)
          }}
        >
          {elements.map((element) => {
            const active = element.id === selectedId
            return (
              <div
                key={element.id}
                role="button" aria-label={element.label || element.type} aria-pressed={active} tabIndex={0}
                onPointerDown={event => beginDrag(event, element)}
                onPointerMove={moveDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} onPointerUp={endDrag}
                onClick={() => setSelectedId(element.id)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedId(element.id)
                  }
                }}
                style={{
                  position: 'absolute',
                  touchAction: active ? 'none' : 'auto',
                  left: element.x,
                  top: element.y,
                  width: element.width,
                  height: element.height,
                  borderRadius: element.radius,
                  padding: element.padding,
                  border: `1px solid ${active ? t.accent : element.border}`,
                  background: element.bg,
                  color: element.fg,
                  fontSize: element.fontSize,
                  fontWeight: element.weight,
                  textAlign: element.align,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent:
                    element.align === 'left'
                      ? 'flex-start'
                      : element.align === 'right'
                        ? 'flex-end'
                        : 'center',
                  boxShadow: active ? `0 0 0 1px rgba(${rgb},0.35), 0 12px 28px rgba(2,6,23,0.45)` : '0 8px 24px rgba(2,6,23,0.22)',
                  cursor: 'grab',
                  userSelect: 'none',
                  transition: 'box-shadow 120ms ease, transform 120ms ease',
                  transform: active ? 'translateZ(0)' : 'none',
                  overflow: 'hidden',
                }}
              >
                <div
                  data-builder-ignore-drag="true"
                  style={{
                    position: 'absolute',
                    left: 8,
                    top: 6,
                    fontSize: 9,
                    letterSpacing: 0.7,
                    textTransform: 'uppercase',
                    opacity: 0.58,
                    pointerEvents: 'none',
                  }}
                >
                  {element.type}
                </div>
                {renderBuilderElementContent(element)}
              </div>
            )
          })}
        </div>
        </div>
      </div>
      <ToolPanel width={255} mobile={isMobile} title="Details" open={panel === 'inspector'} onClose={() => setPanel(null)}>
        {!selected ? (
          <div style={{ fontSize: 12, opacity: 0.6, lineHeight: 1.6 }}>
            Wähle ein Element auf dem Canvas aus. Du kannst es direkt ziehen und hier exakt per Zahlen oder Slider anpassen.
          </div>
        ) : (
          <>
            <InspectorRow label="Text">
              <input
                value={selected.label}
                onChange={(event) => patchSelected({ label: event.target.value })}
                style={{
                  width: '100%',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.13)',
                  background: 'rgba(255,255,255,0.06)',
                  color: 'inherit',
                  padding: '6px 8px',
                  fontSize: 11,
                }}
              />
            </InspectorRow>
            <InspectorRow label="Position X">
              <NumberInput value={selected.x} min={0} max={BUILDER_CANVAS_WIDTH - selected.width} onChange={(next) => patchSelected({ x: Math.min(snap(next), BUILDER_CANVAS_WIDTH - selected.width) })} />
            </InspectorRow>
            <InspectorRow label="Position Y">
              <NumberInput value={selected.y} min={0} max={BUILDER_CANVAS_HEIGHT - selected.height} onChange={(next) => patchSelected({ y: Math.min(snap(next), BUILDER_CANVAS_HEIGHT - selected.height) })} />
            </InspectorRow>
            <InspectorRow label="Width">
              <NumberInput value={selected.width} min={48} max={1200} onChange={(next) => patchSelected({ width: snap(next) })} />
            </InspectorRow>
            <InspectorRow label="Height">
              <NumberInput value={selected.height} min={32} max={760} onChange={(next) => patchSelected({ height: snap(next) })} />
            </InspectorRow>
            <InspectorRow label="Padding">
              <NumberInput value={selected.padding} min={0} max={80} onChange={(next) => patchSelected({ padding: clamp(next, 0, 80) })} />
            </InspectorRow>
            <InspectorRow label="Radius">
              <NumberInput value={selected.radius} min={0} max={90} onChange={(next) => patchSelected({ radius: clamp(next, 0, 90) })} />
            </InspectorRow>
            <InspectorRow label="Font Size">
              <NumberInput value={selected.fontSize} min={8} max={72} onChange={(next) => patchSelected({ fontSize: clamp(next, 8, 72) })} />
            </InspectorRow>
            <InspectorRow label="Font Weight">
              <NumberInput value={selected.weight} min={100} max={900} onChange={(next) => patchSelected({ weight: clamp(Math.round(next / 100) * 100, 100, 900) })} />
            </InspectorRow>
            <div role="group" aria-label="Textausrichtung">
              <div style={{ display: 'flex', gap: 4 }}>
                {(['left', 'center', 'right'] as const).map((option) => (
                  <button
                    key={option}
                    onClick={() => patchSelected({ align: option })}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: 7,
                      border: `1px solid ${selected.align === option ? t.accent : 'rgba(255,255,255,0.15)'}`,
                      background: selected.align === option ? `rgba(${rgb},0.16)` : 'rgba(255,255,255,0.04)',
                      color: selected.align === option ? t.accent : 'inherit',
                      cursor: 'pointer',
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: 'capitalize',
                    }}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <InspectorRow label="Background">
              <input
                value={selected.bg}
                onChange={(event) => patchSelected({ bg: event.target.value })}
                style={{
                  width: '100%',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.13)',
                  background: 'rgba(255,255,255,0.06)',
                  color: 'inherit',
                  padding: '6px 8px',
                  fontSize: 11,
                  fontFamily: 'monospace',
                }}
              />
            </InspectorRow>
            <InspectorRow label="Text Color">
              <input
                value={selected.fg}
                onChange={(event) => patchSelected({ fg: event.target.value })}
                style={{
                  width: '100%',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.13)',
                  background: 'rgba(255,255,255,0.06)',
                  color: 'inherit',
                  padding: '6px 8px',
                  fontSize: 11,
                  fontFamily: 'monospace',
                }}
              />
            </InspectorRow>
            <InspectorRow label="Border Color">
              <input
                value={selected.border}
                onChange={(event) => patchSelected({ border: event.target.value })}
                style={{
                  width: '100%',
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.13)',
                  background: 'rgba(255,255,255,0.06)',
                  color: 'inherit',
                  padding: '6px 8px',
                  fontSize: 11,
                  fontFamily: 'monospace',
                }}
              />
            </InspectorRow>
          </>
        )}
      </ToolPanel>
    </div>
  )
}
