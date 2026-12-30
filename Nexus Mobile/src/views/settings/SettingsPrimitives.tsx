import React, { type ReactNode } from 'react'
import { Check, ChevronRight, type LucideIcon } from 'lucide-react'

export function Group({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return <section className="ns-group">
    <h2>{title}</h2>
    <div className="ns-list">{children}</div>
    {note && <p className="ns-note">{note}</p>}
  </section>
}

export function Action({ label, hint, icon: Icon, next, selected, danger, onClick, disabled }: {
  label: string
  hint?: string
  icon?: LucideIcon
  next?: boolean
  selected?: boolean
  danger?: boolean
  onClick: React.MouseEventHandler<HTMLButtonElement>
  disabled?: boolean
}) {
  return <button type="button" className="ns-row" onClick={onClick} disabled={disabled}
    aria-pressed={selected} data-danger={danger} aria-label={hint ? undefined : label}>
    {Icon && <Icon aria-hidden size={20} />}
    <span>{label}{hint && <small>{hint}</small>}</span>
    {selected && <Check size={19} aria-hidden />}
    {next && <ChevronRight className="ns-next" aria-hidden size={18} />}
  </button>
}

export function Toggle({ label, checked, onChange, hint, icon: Icon }: {
  label: string
  checked: boolean
  hint?: string
  icon?: LucideIcon
  onChange: (value: boolean) => void
}) {
  return <button type="button" role="switch" className="ns-row" aria-checked={checked} aria-label={label}
    onClick={() => onChange(!checked)}>
    {Icon && <Icon size={20} aria-hidden />}
    <span>{label}{hint && <small>{hint}</small>}</span>
    <i className="ns-switch" aria-hidden />
  </button>
}

export function Slider({ label, value, min, max, step = 1, unit = '', onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (value: number) => void
}) {
  const formatted = value.toLocaleString('de-DE') + unit
  return <label className="ns-control ns-range">
    <span>{label}<b>{formatted}</b></span>
    <input type="range" min={min} max={max} step={step} value={value}
      aria-label={label} aria-valuetext={formatted}
      onChange={event => onChange(event.target.valueAsNumber)} />
  </label>
}

export function Choice<Value extends string>({ label, value, options, onChange }: {
  label: string
  value: Value
  options: Record<Value, string>
  onChange: (value: Value) => void
}) {
  return <label className="ns-control">
    {label}
    <select value={value} onChange={event => onChange(event.target.value as Value)}>
      {!Object.prototype.hasOwnProperty.call(options, value) && <option value={value}>{value}</option>}
      {Object.keys(options).map(key => <option value={key} key={key}>{options[key]}</option>)}
    </select>
  </label>
}
