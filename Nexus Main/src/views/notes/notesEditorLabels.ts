export function notesShortcuts(platform: string) {
  const apple = /Mac|iPhone|iPad|iPod/i.test(platform)
  const shortcut = (key: string) => (apple ? '⌘' : 'Strg+') + key
  return {
    shortcut,
    save: 'Speichern (' + shortcut('S') + ')',
    saveKeys: apple ? 'Meta+S' : 'Control+S',
    redo: apple ? '⇧⌘Z' : shortcut('Y'),
    searchKeys: apple ? 'Meta+F' : 'Control+F',
  }
}

export function wordCountLabel(count: number) {
  return count + (count === 1 ? ' Wort' : ' Wörter')
}

const matchLabels: Readonly<Record<string, string>> = {
  recent: 'Zuletzt bearbeitet',
  'exact-title': 'Genauer Titel',
  'title-prefix': 'Titelanfang',
  title: 'Titel',
  tag: 'Schlagwort',
  wikilink: 'Verweis',
  content: 'Inhalt',
}

export const notesMatchLabel = (reason: string) => matchLabels[reason] ?? 'Treffer'
