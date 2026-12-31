import React, { useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import type { PlanningDateProps } from '@nexus/core/planning/PlanningPanel'
import './calendarDateField.css'

const units = ['Tag', 'Monat', 'Jahr'] as const
const placeholders = ['TT', 'MM', 'JJJJ']
const pad = (text: string) => text.padStart(2, '0')

function parse(value: string) {
  const [date, time = ''] = value.split('T')
  const [year = '', month = '', day = ''] = date.split('-')
  return [day, month, year, time]
}

function asDate([day, month, year]: string[]) {
  if (!day || !month || year.length !== 4 || year === '0000') return ''
  const date = year + '-' + pad(month) + '-' + pad(day)
  const instant = new Date(date + 'T00:00:00Z')
  return Number.isFinite(instant.getTime()) && instant.toISOString().startsWith(date + 'T') ? date : ''
}

// Chromium localizes the native year part as “Baujahr” on some Macs. Keep
// its calendar popup, but give each editable segment its own German name.
export function CalendarDateField({ label, caption, value, onChange, withTime, required }: PlanningDateProps) {
  const [draft, setDraft] = useState(() => parse(value))
  const navigation = !caption
  const sent = useRef(value)
  const picker = useRef<HTMLInputElement>(null)
  const year = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (value !== sent.current) setDraft(parse(value))
    sent.current = value
  }, [value])
  const date = asDate(draft)
  const partial = !date && draft.slice(0, 3).some(Boolean)
  useLayoutEffect(() => {
    year.current?.setCustomValidity(partial ? 'Bitte gib ein gültiges Datum ein.' : '')
  }, [partial])

  function change(index: number, text: string) {
    const next = [...draft]
    next[index] = text
    setDraft(next)
    const valid = asDate(next)
    const result = valid && (!withTime || next[3]) ? valid + (withTime ? 'T' + next[3] : '') : ''
    if (result !== value && (result || !navigation)) {
      sent.current = result
      onChange(result)
    }
  }

  return <div className="nx-date-field" role="group" aria-label={caption || 'Datum wählen'}>
    {caption && <span>{caption}</span>}
    <div className="nx-date-parts" onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
      if (date) setDraft([pad(draft[0]), pad(draft[1]), draft[2], draft[3]])
      else if (navigation) setDraft(parse(value))
    }}>
      {units.map((unit, index) => <React.Fragment key={unit}>
        {index > 0 && <span aria-hidden="true">.</span>}
        <input ref={index === 2 ? year : undefined} type="text" inputMode="numeric"
          autoComplete="off" maxLength={placeholders[index].length} placeholder={placeholders[index]}
          required={required} aria-label={unit + ' · ' + label} value={draft[index]}
          onFocus={event => event.currentTarget.select()}
          onChange={event => {
            const text = event.currentTarget.value
            if (/^\d*$/.test(text)) change(index, text)
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            const limit = [31, 12, 9999][index]
            const number = Number(draft[index]) + (event.key === 'ArrowUp' ? 1 : -1)
            change(index, String(Math.max(1, Math.min(limit, number))).padStart(placeholders[index].length, '0'))
          }} />
      </React.Fragment>)}
      {withTime && <input type="time" aria-label={'Uhrzeit · ' + label} required={required}
        value={draft[3]} onChange={event => change(3, event.currentTarget.value)} />}
      <input ref={picker} className="nx-native-calendar" type={withTime ? 'datetime-local' : 'date'}
        tabIndex={-1} aria-hidden="true" aria-label={label} value={value}
        onChange={event => {
          const picked = event.currentTarget.value
          if (!picked && navigation) return
          setDraft(parse(picked))
          onChange(picked)
        }}/>
      <button type="button" aria-label={'Kalender öffnen · ' + label}
        onClick={() => picker.current?.showPicker?.()}><CalendarDays size={16} aria-hidden/></button>
    </div>
  </div>
}
