import React, { useDeferredValue, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import {
  EMOJI_ALIAS_TEXT, NOTES_EMOJI_GROUPS, normalizeEmojiQueryText,
} from '../../../../Nexus Main/src/views/notes/notesEmojiData'
import unicode from '../../../../Nexus Main/src/views/notes/notesEmojiUnicode.json'

const names = new Map<string, string>()
for (const [, , entries] of unicode.groups as [string, string, [string, string][]][]) {
  for (const [symbol, name] of entries) names.set(symbol, name)
}
const keywords = new Map<string, string>()
for (const category of NOTES_EMOJI_GROUPS) {
  for (const symbol of category.emojis) {
    keywords.set(symbol, [keywords.get(symbol), category.keywords, category.label].join(' '))
    if (!names.has(symbol)) names.set(symbol, symbol)
  }
}
const all = Array.from(names, ([symbol, name]) => ({
  symbol, keywords: normalizeEmojiQueryText([symbol, name, keywords.get(symbol), EMOJI_ALIAS_TEXT.get(symbol)].join(' ')),
}))

export default function NotesEmojiPicker({ onInsert }: { onInsert: (symbol: string) => void }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [limit, setLimit] = useState(96)
  const deferred = useDeferredValue(query)
  const results = useMemo(() => {
    const tokens = normalizeEmojiQueryText(deferred.trim()).split(/\s+/)
    const category = NOTES_EMOJI_GROUPS.find(entry => entry.id === group)
    if (!deferred.trim() && category) return category.emojis
    return all.filter(item => tokens.every(token => item.keywords.includes(token))).map(item => item.symbol)
  }, [deferred, group])
  return <>
    <div className="nn-search"><Search size={18} />
      <input type="search" value={query} aria-label="Emojis suchen" placeholder="Emoji oder Name"
        onChange={event => { setQuery(event.target.value); setGroup(''); setLimit(96) }} />
    </div>
    <select value={group} aria-label="Emoji-Kategorie" onChange={event => { setGroup(event.target.value); setQuery(''); setLimit(96) }}>
      <option value="">Alle Kategorien</option>
      {NOTES_EMOJI_GROUPS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
    </select>
    <div className="nn-emoji" aria-busy={deferred !== query}>
      {results.slice(0, limit).map(symbol => <button key={symbol} aria-label={names.get(symbol)} disabled={deferred !== query}
        onClick={() => onInsert(symbol)}>{symbol}</button>)}
    </div>
    {!results.length && <p>Keine passenden Emojis.</p>}
    {results.length > limit && <button className="nn-wide" onClick={() => setLimit(limit + 96)}>Weitere Emojis</button>}
  </>
}
