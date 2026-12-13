import React from 'react'
import type { Reminder, Task } from '../../store/appStore'
import {
  parseNotesReminderMagic,
  parseNotesTaskMagic,
} from './notesMagicPlanning'

export type NotesMagicPlanningActions = {
  tasks: Task[]
  reminders: Reminder[]
  onCreateTask?: (content: string) => void
  onCreateReminder?: (content: string) => void
}

type NotesMagicActions = Partial<NotesMagicPlanningActions> & {
  onToggleChecklist?: (content: string) => void
  readOnlyChecklist?: boolean
}

function formatMagicDate(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function MagicMetaPill({ children, accent }: { children: React.ReactNode; accent: string }) {
  return (
    <span style={{
      borderRadius: 999,
      border: `1px solid ${accent}40`,
      background: `${accent}18`,
      color: accent,
      fontSize: 10,
      fontWeight: 800,
      padding: '2px 7px',
      textTransform: 'uppercase',
      letterSpacing: '0.04em',
    }}>
      {children}
    </span>
  )
}

function MagicList({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean)
  return (
    <div className="nx-magic-fade" style={{
      border: `1px solid rgba(255,255,255,0.08)`, borderRadius: 10,
      overflow: 'hidden', margin: '12px 0',
    }}>
      {rows.map((row, i) => {
        const [label, detail] = row.split('|').map(s => s.trim())
        return (
          <div key={i} className="nx-surface-row" data-active="false" style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '9px 14px',
            background: i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent',
            borderBottom: i < rows.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none',
            fontSize: 13,
            ['--nx-row-hover-bg' as any]: 'rgba(255,255,255,0.05)',
          }}>
            <span style={{ opacity: 0.85 }}>{label}</span>
            {detail && <span style={{ color: accent, fontWeight: 600, fontSize: 12, background: `${accent}18`, padding: '2px 8px', borderRadius: 20 }}>{detail}</span>}
          </div>
        )
      })}
    </div>
  )
}

function MagicChecklist({ content, accent, onToggle, readOnly }: { content: string; accent: string; onToggle?: (value: string) => void; readOnly?: boolean }) {
  const parsed = React.useMemo(() => (
    content
      .split('\n')
      .map((row, line) => {
        const [labelRaw, doneRaw] = row.split('|').map(s => s.trim())
        const done = ['1', 'true', 'done', 'x', 'yes', 'y'].includes((doneRaw || '').toLowerCase())
        return { label: labelRaw || 'Neuer Punkt', done, line, nonEmpty: Boolean(row.trim()) }
      })
      .filter(row => row.nonEmpty)
  ), [content])
  const [items, setItems] = React.useState(parsed)

  React.useEffect(() => {
    setItems(parsed)
  }, [parsed])

  const doneCount = items.filter((item) => item.done).length
  const progress = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0

  return (
    <div className="nx-magic-fade" style={{
      border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 12,
      padding: '10px 12px',
      margin: '12px 0',
      background: 'linear-gradient(155deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02))',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Checklist</div>
        <div style={{ fontSize: 11, fontWeight: 700, color: accent }}>
          {doneCount}/{items.length} ({progress}%)
        </div>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: 10 }}>
        <div style={{
          width: `${progress}%`,
          height: '100%',
          borderRadius: 999,
          background: `linear-gradient(90deg, ${accent}bb, ${accent})`,
          transition: 'width 0.25s ease',
        }} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((item, i) => (
          <button
            type="button"
            key={i}
            disabled={readOnly}
            aria-pressed={item.done}
            onClick={() => {
              if (onToggle) {
                const rows = content.split('\n')
                const fields = rows[item.line].split('|')
                fields[1] = ' ' + String(!item.done)
                rows[item.line] = fields.join('|')
                onToggle(rows.join('\n'))
                return
              }
              setItems((prev) => prev.map((entry, index) => (
                index === i ? { ...entry, done: !entry.done } : entry
              )))
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: '100%',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 9,
              padding: '8px 10px',
              background: item.done ? `${accent}18` : 'rgba(255,255,255,0.03)',
              color: 'inherit',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span style={{
              width: 16,
              height: 16,
              borderRadius: 4,
              border: `1px solid ${item.done ? accent : 'rgba(255,255,255,0.35)'}`,
              display: 'grid',
              placeItems: 'center',
              color: accent,
              fontSize: 11,
              fontWeight: 800,
              flexShrink: 0,
              background: item.done ? `${accent}30` : 'transparent',
            }}>
              {item.done ? '✓' : ''}
            </span>
            <span style={{
              fontSize: 12,
              opacity: item.done ? 0.65 : 0.92,
              textDecoration: item.done ? 'line-through' : 'none',
            }}>
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

const ALERT_COLORS: Record<string, { bg: string; border: string; icon: string }> = {
  info:    { bg: 'rgba(0,122,255,0.1)',    border: 'rgba(0,122,255,0.35)',    icon: 'ℹ️' },
  success: { bg: 'rgba(48,209,88,0.1)',   border: 'rgba(48,209,88,0.35)',   icon: '✅' },
  warning: { bg: 'rgba(255,159,10,0.1)',  border: 'rgba(255,159,10,0.35)',  icon: '⚠️' },
  error:   { bg: 'rgba(255,69,58,0.1)',   border: 'rgba(255,69,58,0.35)',   icon: '❌' },
  magic:   { bg: 'rgba(191,90,242,0.1)',  border: 'rgba(191,90,242,0.35)',  icon: '✨' },
}

function MagicAlert({ content }: { content: string }) {
  const lines = content.trim().split('\n')
  const type = lines[0]?.trim().toLowerCase() || 'info'
  const msg = lines.slice(1).join('\n').trim()
  const s = ALERT_COLORS[type] || ALERT_COLORS.info
  return (
    <div className="nx-magic-fade" style={{
      background: s.bg, border: `1px solid ${s.border}`,
      borderRadius: 10, padding: '10px 14px', margin: '12px 0', fontSize: 13,
      display: 'flex', alignItems: 'flex-start', gap: 8,
    }}>
      <span style={{ fontSize: 16, lineHeight: 1.4 }}>{s.icon}</span>
      <span style={{ lineHeight: 1.55 }}>{msg}</span>
    </div>
  )
}

function MagicProgress({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean)
  return (
    <div className="nx-magic-fade" style={{ margin: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map((row, i) => {
        const [label, pct] = row.split('|').map(s => s.trim())
        const val = Math.min(100, Math.max(0, Number(pct) || 0))
        return (
          <div key={i}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5, opacity: 0.85 }}>
              <span>{label}</span>
              <span style={{ color: accent, fontWeight: 700 }}>{val}%</span>
            </div>
            <div style={{ height: 7, background: 'rgba(255,255,255,0.08)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                width: `${val}%`, height: '100%',
                background: `linear-gradient(90deg, ${accent}bb, ${accent})`,
                borderRadius: 4, transition: 'width 0.6s cubic-bezier(0.4,0,0.2,1)',
                boxShadow: `0 0 8px ${accent}55`,
              }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function MagicTimeline({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean)
  return (
    <div className="nx-magic-fade" style={{ margin: '12px 0', paddingLeft: 16, borderLeft: `2px solid ${accent}40` }}>
      {rows.map((row, i) => {
        const [when, what] = row.split('|').map(s => s.trim())
        return (
          <div key={i} style={{ position: 'relative', paddingLeft: 20, marginBottom: 18 }}>
            <div style={{
              position: 'absolute', left: -9, top: 2, width: 14, height: 14, borderRadius: '50%',
              background: i === 0 ? accent : 'rgba(255,255,255,0.1)',
              border: `2px solid ${i === 0 ? accent : 'rgba(255,255,255,0.2)'}`,
              boxShadow: i === 0 ? `0 0 10px ${accent}66` : 'none',
              transition: 'all 0.2s',
            }} />
            <div style={{ fontSize: 10, color: accent, fontWeight: 700, marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{when}</div>
            <div style={{ fontSize: 13, opacity: 0.85, lineHeight: 1.5 }}>{what}</div>
          </div>
        )
      })}
    </div>
  )
}

function MagicGrid({ content }: { content: string }) {
  const lines = content.trim().split('\n').filter(Boolean)
  const cols = parseInt(lines[0]) || 2
  const items = lines.slice(1)
  return (
    <div className="nx-magic-fade" style={{
      display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`,
      gap: 8, margin: '12px 0',
    }}>
      {items.map((item, i) => (
        <div key={i} className="nx-surface-row" data-active="false" style={{
          background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 8, padding: '10px 12px', fontSize: 13, lineHeight: 1.5,
          ['--nx-row-hover-bg' as any]: 'rgba(255,255,255,0.07)',
        }}>
          {item}
        </div>
      ))}
    </div>
  )
}

function MagicCard({ content, accent }: { content: string; accent: string }) {
  const parts = content.trim().split('|').map(s => s.trim())
  const imgSrc = parts[0]; const title = parts[1]; const desc = parts[2]
  return (
    <div className="nx-magic-fade" style={{
      border: `1px solid rgba(255,255,255,0.1)`, borderRadius: 12, overflow: 'hidden',
      margin: '12px 0', background: 'rgba(255,255,255,0.03)',
      transition: 'transform 0.2s, box-shadow 0.2s',
    }}>
      {imgSrc && imgSrc.startsWith('http') && (
        <img src={imgSrc} alt={title || 'card'} style={{ width: '100%', height: 140, objectFit: 'cover', display: 'block' }} />
      )}
      <div style={{ padding: '12px 14px' }}>
        {title && <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 5 }}>{title}</div>}
        {desc && <div style={{ fontSize: 12, opacity: 0.6, lineHeight: 1.55 }}>{desc}</div>}
      </div>
    </div>
  )
}

function MagicMetrics({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean).map((row) => {
    const [label, value, delta] = row.split('|').map(s => s.trim())
    return { label, value, delta }
  })
  return (
    <div className="nx-magic-fade" style={{
      display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
      gap: 10, margin: '12px 0',
    }}>
      {rows.map((row, i) => (
        <div key={i} style={{
          borderRadius: 10, padding: '10px 12px',
          border: '1px solid rgba(255,255,255,0.1)',
          background: `linear-gradient(155deg, ${accent}14, rgba(255,255,255,0.03))`,
        }}>
          <div style={{ fontSize: 10, opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{row.label || `KPI ${i + 1}`}</div>
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, lineHeight: 1.1 }}>{row.value || '0'}</div>
          {row.delta && (
            <div style={{
              marginTop: 6, fontSize: 11, fontWeight: 700, display: 'inline-flex',
              padding: '2px 8px', borderRadius: 999, background: `${accent}22`, color: accent,
            }}>
              {row.delta}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function MagicSteps({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean).map((row) => {
    const [title, detail] = row.split('|').map(s => s.trim())
    return { title, detail }
  })
  return (
    <div className="nx-magic-fade" style={{ margin: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map((row, i) => (
        <div key={i} style={{ display: 'flex', gap: 10 }}>
          <div style={{
            width: 22, height: 22, borderRadius: '50%',
            background: `${accent}26`, border: `1px solid ${accent}55`, color: accent,
            fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0,
          }}>
            {i + 1}
          </div>
          <div style={{
            flex: 1, borderRadius: 8, padding: '8px 10px',
            border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)',
          }}>
            <div style={{ fontSize: 12, fontWeight: 700 }}>{row.title || `Step ${i + 1}`}</div>
            {row.detail && <div style={{ fontSize: 12, opacity: 0.68, marginTop: 3, lineHeight: 1.5 }}>{row.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  )
}

function MagicQuadrant({ content, accent }: { content: string; accent: string }) {
  const rows = content.trim().split('\n').filter(Boolean).map((row) => {
    const [title, detail] = row.split('|').map(s => s.trim())
    return { title, detail }
  })
  while (rows.length < 4) rows.push({ title: `Quadrant ${rows.length + 1}`, detail: '' })
  return (
    <div className="nx-magic-fade" style={{
      display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, margin: '12px 0',
    }}>
      {rows.slice(0, 4).map((row, i) => (
        <div key={i} style={{
          minHeight: 86, borderRadius: 10, padding: '8px 10px',
          border: `1px solid ${accent}26`, background: `${accent}12`,
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: accent }}>{row.title || `Quadrant ${i + 1}`}</div>
          <div style={{ fontSize: 12, opacity: 0.76, marginTop: 4, lineHeight: 1.45 }}>{row.detail || 'Inhalt hinzufügen'}</div>
        </div>
      ))}
    </div>
  )
}

const CALLOUT_STYLES: Record<string, { border: string; bg: string; icon: string }> = {
  info: { border: 'rgba(0,122,255,0.35)', bg: 'rgba(0,122,255,0.1)', icon: 'ℹ️' },
  success: { border: 'rgba(48,209,88,0.35)', bg: 'rgba(48,209,88,0.1)', icon: '✅' },
  warning: { border: 'rgba(255,159,10,0.35)', bg: 'rgba(255,159,10,0.12)', icon: '⚠️' },
  error: { border: 'rgba(255,69,58,0.35)', bg: 'rgba(255,69,58,0.1)', icon: '⛔' },
  tip: { border: 'rgba(191,90,242,0.35)', bg: 'rgba(191,90,242,0.11)', icon: '💡' },
}

function MagicCallout({ content }: { content: string }) {
  const lines = content.trim().split('\n').filter(Boolean)
  const [typeRaw = 'info', titleRaw = 'Hinweis'] = (lines[0] || 'info | Hinweis').split('|').map(v => v.trim())
  const body = lines.slice(1).join('\n').trim() || 'Details ergänzen'
  const type = typeRaw.toLowerCase()
  const style = CALLOUT_STYLES[type] || CALLOUT_STYLES.info
  return (
    <div className="nx-magic-fade" style={{
      margin: '12px 0',
      borderRadius: 10,
      border: `1px solid ${style.border}`,
      background: style.bg,
      padding: '10px 12px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
        <span style={{ fontSize: 14 }}>{style.icon}</span>
        <span style={{ fontSize: 12, fontWeight: 700 }}>{titleRaw || 'Hinweis'}</span>
      </div>
      <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{body}</div>
    </div>
  )
}

function MagicKanban({ content, accent }: { content: string; accent: string }) {
  const entries = content
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const [laneRaw, taskRaw] = row.split('|').map((v) => v.trim())
      return {
        lane: laneRaw || 'Backlog',
        task: taskRaw || 'Neuer Task',
      }
    })
  const laneOrder = ['Backlog', 'Todo', 'Offen', 'Doing', 'In Arbeit', 'Review', 'Prüfung', 'Done', 'Fertig', 'Erledigt']
  const laneMap = new Map<string, string[]>()
  entries.forEach((entry) => {
    if (!laneMap.has(entry.lane)) laneMap.set(entry.lane, [])
    laneMap.get(entry.lane)!.push(entry.task)
  })
  const lanes = Array.from(laneMap.keys()).sort((a, b) => {
    const ai = laneOrder.indexOf(a)
    const bi = laneOrder.indexOf(b)
    if (ai === -1 && bi === -1) return 0 // Retain the author's order for custom columns.
    if (ai === -1) return 1
    if (bi === -1) return -1
    return ai - bi
  })
  return (
    <div className="nx-magic-fade" style={{
      margin: '12px 0',
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 132px), 1fr))',
      gap: 8,
    }}>
      {lanes.length === 0 && (
        <div style={{ fontSize: 12, opacity: 0.55 }}>Keine Kanban-Einträge</div>
      )}
      {lanes.map((lane) => {
        const tasks = laneMap.get(lane) || []
        return (
          <div key={lane} style={{
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(255,255,255,0.04)',
            padding: 8,
          }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: `color-mix(in srgb, ${accent} 52%, currentColor)`, letterSpacing: '0.025em', marginBottom: 7 }}>
              {lane}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {tasks.map((task, index) => (
                <div key={`${lane}-${index}`} style={{
                  borderRadius: 7,
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'rgba(0,0,0,0.16)',
                  padding: '6px 8px',
                  fontSize: 12,
                  lineHeight: 1.45,
                }}>
                  {task}
                </div>
              ))}
              {tasks.length === 0 && (
                <div style={{ fontSize: 11, opacity: 0.5, padding: '2px 0' }}>Keine Tasks</div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function MagicDetails({ content, accent }: { content: string; accent: string }) {
  const lines = content.trim().split('\n')
  const title = lines[0]?.trim() || 'Mehr anzeigen'
  const body = lines.slice(1).join('\n').trim() || 'Details ergaenzen'
  return (
    <details className="nx-magic-fade" style={{
      margin: '12px 0',
      borderRadius: 12,
      border: `1px solid ${accent}33`,
      background: `${accent}12`,
      padding: '9px 11px',
    }}>
      <summary style={{
        cursor: 'pointer',
        fontSize: 12,
        fontWeight: 800,
        color: accent,
        listStyle: 'none',
      }}>
        {title}
      </summary>
      <div style={{
        marginTop: 8,
        fontSize: 12,
        lineHeight: 1.6,
        opacity: 0.82,
        whiteSpace: 'pre-wrap',
      }}>
        {body}
      </div>
    </details>
  )
}

function MagicLinkedTask({
  content,
  accent,
  planning,
}: {
  content: string
  accent: string
  planning?: NotesMagicPlanningActions
}) {
  const payload = React.useMemo(() => parseNotesTaskMagic(content), [content])
  const linkedTask = payload.linkedTaskId
    ? planning?.tasks.find((task) => task.id === payload.linkedTaskId)
    : undefined
  const status = linkedTask?.status ?? payload.status
  const priority = linkedTask?.priority ?? payload.priority
  const deadline = linkedTask?.deadline ?? payload.deadline
  const desc = linkedTask?.desc || payload.desc

  return (
    <div className="nx-magic-fade" style={{
      margin: '12px 0',
      borderRadius: 12,
      border: `1px solid ${linkedTask ? accent + '44' : 'rgba(255,255,255,0.11)'}`,
      background: `linear-gradient(145deg, ${accent}14, rgba(255,255,255,0.035))`,
      padding: '11px 12px',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        marginBottom: 8,
        flexWrap: 'wrap',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span style={{
            width: 18,
            height: 18,
            borderRadius: 5,
            border: `1px solid ${accent}55`,
            display: 'grid',
            placeItems: 'center',
            color: accent,
            fontSize: 11,
            fontWeight: 900,
            flexShrink: 0,
          }}>
            T
          </span>
          <span style={{ fontSize: 12, fontWeight: 800, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {linkedTask?.title || payload.title}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
          <MagicMetaPill accent={accent}>{status}</MagicMetaPill>
          <MagicMetaPill accent={priority === 'high' ? '#FF453A' : accent}>{priority}</MagicMetaPill>
        </div>
      </div>

      {desc && (
        <div style={{
          fontSize: 12,
          lineHeight: 1.55,
          opacity: 0.72,
          whiteSpace: 'pre-wrap',
          marginBottom: 8,
        }}>
          {desc}
        </div>
      )}

      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        flexWrap: 'wrap',
      }}>
        <div style={{ fontSize: 11, opacity: 0.58 }}>
          {linkedTask
            ? `Linked Task: ${linkedTask.id}`
            : deadline
              ? `Faellig: ${deadline}`
              : 'Noch nicht als echte Task verknuepft'}
        </div>
        <button
          type="button"
          className="nx-notes-magic-action"
          disabled={Boolean(linkedTask) || !planning?.onCreateTask}
          title={linkedTask ? 'Task ist bereits verknuepft' : 'Aus diesem Magic Element eine Task erstellen'}
          onClick={(event) => {
            event.stopPropagation()
            planning?.onCreateTask?.(content)
          }}
          style={{
            border: `1px solid ${accent}38`,
            borderRadius: 999,
            background: linkedTask ? `${accent}14` : `${accent}22`,
            color: accent,
            cursor: linkedTask || !planning?.onCreateTask ? 'default' : 'pointer',
            fontSize: 11,
            fontWeight: 800,
            padding: '5px 9px',
            opacity: linkedTask ? 0.62 : 1,
          }}
        >
          {linkedTask ? 'Verknuepft' : 'Task erstellen'}
        </button>
      </div>
    </div>
  )
}

function MagicLinkedReminder({
  content,
  accent,
  planning,
}: {
  content: string
  accent: string
  planning?: NotesMagicPlanningActions
}) {
  const payload = React.useMemo(() => parseNotesReminderMagic(content), [content])
  const linkedReminder = payload.linkedReminderId
    ? planning?.reminders.find((reminder) => reminder.id === payload.linkedReminderId)
    : undefined
  const datetime = linkedReminder?.datetime ?? payload.datetime
  const repeat = linkedReminder?.repeat ?? payload.repeat
  const msg = linkedReminder?.msg || payload.msg

  return (
    <div className="nx-magic-fade" style={{
      margin: '12px 0',
      borderRadius: 12,
      border: `1px solid ${linkedReminder ? accent + '44' : 'rgba(255,255,255,0.11)'}`,
      background: `linear-gradient(145deg, ${accent}16, rgba(255,255,255,0.035))`,
      padding: '11px 12px',
    }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        marginBottom: 8,
        flexWrap: 'wrap',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span style={{
            width: 18,
            height: 18,
            borderRadius: 5,
            border: `1px solid ${accent}55`,
            display: 'grid',
            placeItems: 'center',
            color: accent,
            fontSize: 11,
            fontWeight: 900,
            flexShrink: 0,
          }}>
            R
          </span>
          <span style={{ fontSize: 12, fontWeight: 800, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {linkedReminder?.title || payload.title}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
          <MagicMetaPill accent={accent}>{repeat}</MagicMetaPill>
          {linkedReminder?.done && <MagicMetaPill accent="#30D158">done</MagicMetaPill>}
        </div>
      </div>

      {msg && (
        <div style={{
          fontSize: 12,
          lineHeight: 1.55,
          opacity: 0.72,
          whiteSpace: 'pre-wrap',
          marginBottom: 8,
        }}>
          {msg}
        </div>
      )}

      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        flexWrap: 'wrap',
      }}>
        <div style={{ fontSize: 11, opacity: 0.58 }}>
          {linkedReminder
            ? `Linked Reminder: ${linkedReminder.id}`
            : datetime
              ? `Zeitpunkt: ${formatMagicDate(datetime)}`
              : 'Noch nicht als echter Reminder verknuepft'}
        </div>
        <button
          type="button"
          className="nx-notes-magic-action"
          disabled={Boolean(linkedReminder) || !planning?.onCreateReminder}
          title={linkedReminder ? 'Reminder ist bereits verknuepft' : 'Aus diesem Magic Element einen Reminder erstellen'}
          onClick={(event) => {
            event.stopPropagation()
            planning?.onCreateReminder?.(content)
          }}
          style={{
            border: `1px solid ${accent}38`,
            borderRadius: 999,
            background: linkedReminder ? `${accent}14` : `${accent}22`,
            color: accent,
            cursor: linkedReminder || !planning?.onCreateReminder ? 'default' : 'pointer',
            fontSize: 11,
            fontWeight: 800,
            padding: '5px 9px',
            opacity: linkedReminder ? 0.62 : 1,
          }}
        >
          {linkedReminder ? 'Verknuepft' : 'Reminder erstellen'}
        </button>
      </div>
    </div>
  )
}

function renderInlineBadge(text: string, accent: string) {
  if (!text.startsWith('b:')) {
    return <code style={{ fontFamily: 'monospace', background: 'rgba(255,255,255,0.08)', padding: '2px 6px', borderRadius: 4, fontSize: '0.85em' }}>{text}</code>
  }
  const [label, variant] = text.slice(2).split('|')
  const colors: Record<string, string> = {
    magic: accent, success: '#30D158', warning: '#FF9F0A', error: '#FF453A', info: '#007AFF',
  }
  const bg = colors[variant?.toLowerCase()] || accent
  return (
    <span className="nx-badge" style={{
      background: `${bg}22`, color: bg, border: `1px solid ${bg}44`, verticalAlign: 'middle',
    }}>
      {label}
    </span>
  )
}

export function NexusCodeBlock({
  className,
  children,
  accent,
  planning,
}: {
  className?: string
  children: React.ReactNode
  accent: string
  planning?: NotesMagicActions
}) {
  const lang = (className || '').replace('language-', '')
  const raw = Array.isArray(children) ? children.join('') : String(children ?? '')
  const content = raw.replace(/\n$/, '')

  if (lang === 'nexus-list')     return <MagicList content={content} accent={accent} />
  if (lang === 'nexus-checklist') return <MagicChecklist content={content} accent={accent} onToggle={planning?.onToggleChecklist} readOnly={planning?.readOnlyChecklist} />
  if (lang === 'nexus-alert')    return <MagicAlert content={content} />
  if (lang === 'nexus-progress') return <MagicProgress content={content} accent={accent} />
  if (lang === 'nexus-timeline') return <MagicTimeline content={content} accent={accent} />
  if (lang === 'nexus-grid')     return <MagicGrid content={content} />
  if (lang === 'nexus-card')     return <MagicCard content={content} accent={accent} />
  if (lang === 'nexus-metrics')  return <MagicMetrics content={content} accent={accent} />
  if (lang === 'nexus-steps')    return <MagicSteps content={content} accent={accent} />
  if (lang === 'nexus-quadrant') return <MagicQuadrant content={content} accent={accent} />
  if (lang === 'nexus-callout')  return <MagicCallout content={content} />
  if (lang === 'nexus-kanban')   return <MagicKanban content={content} accent={accent} />
  if (lang === 'nexus-details')  return <MagicDetails content={content} accent={accent} />
  const linkedPlanning = planning?.tasks && planning.reminders ? { ...planning, tasks: planning.tasks, reminders: planning.reminders } : undefined
  if (lang === 'nexus-task')     return <MagicLinkedTask content={content} accent={accent} planning={linkedPlanning} />
  if (lang === 'nexus-reminder') return <MagicLinkedReminder content={content} accent={accent} planning={linkedPlanning} />

  return (
    <pre style={{
      background: 'rgba(0,0,0,0.3)', padding: '12px 16px', borderRadius: 9,
      overflowX: 'auto', fontSize: 12, margin: '8px 0',
      border: '1px solid rgba(255,255,255,0.06)',
    }}>
      <code>{content}</code>
    </pre>
  )
}

export function NexusInlineCode({ children, accent }: { children: React.ReactNode; accent: string }) {
  return <>{renderInlineBadge(String(children ?? ''), accent)}</>
}
