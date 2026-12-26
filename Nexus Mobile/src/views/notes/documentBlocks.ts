import type { Element, ElementContent, Root, Text } from 'hast'
import type { Selection } from './noteEditing'

export type NoteBlock = {
  source: string
  range: Selection
  previous?: Selection
  next?: Selection
  label: string
  language?: string
}

const labels: Record<string, string> = {
  p: 'Absatz', ol: 'Liste', ul: 'Liste', blockquote: 'Zitat', pre: 'Code', table: 'Tabelle', hr: 'Trennlinie',
}

function wikiLinks(node: Text): ElementContent[] {
  const links: ElementContent[] = []
  let at = 0
  for (const match of node.value.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const [target, alias] = match[1].split('|')
    const title = target.split('#')[0].trim()
    if (!title) continue
    if (match.index > at) links.push({ type: 'text', value: node.value.slice(at, match.index) })
    links.push({
      type: 'element', tagName: 'button', properties: { 'data-wiki-title': title },
      children: [{ type: 'text', value: alias?.trim() || target }],
    })
    at = match.index + match[0].length
  }
  if (!at) return [node]
  if (at < node.value.length) links.push({ type: 'text', value: node.value.slice(at) })
  return links
}

function annotate(element: Element, owner?: number) {
  if (['pre', 'code', 'a', 'button'].includes(element.tagName)) return
  const listStart = element.tagName === 'li' ? element.position?.start.offset : owner
  if (element.tagName === 'input' && element.properties.type === 'checkbox' && listStart !== undefined) {
    element.properties['data-task-start'] = listStart
  }
  element.children = element.children.flatMap((child): ElementContent[] => {
    if (child.type === 'text') return wikiLinks(child)
    if (child.type === 'element') annotate(child, listStart)
    return [child]
  })
}

// Decorate the parsed tree. Markdown stays unmodified, so offsets for nested
// checkboxes, repeated Magic blocks and emoji map back to the original source.
export function documentBlocks() {
  return (tree: Root) => {
    const blocks = tree.children.filter((node): node is Element => node.type === 'element' && !!node.position)
    blocks.forEach((element, index) => {
      annotate(element)
      const before = blocks[index - 1]?.position
      const after = blocks[index + 1]?.position
      const block = { ...element }
      const code = element.tagName === 'pre' && element.children[0]
      const language = code && code.type === 'element' ? String(code.properties.className || '').replace(/^language-/, '') : ''
      element.tagName = 'section'
      element.properties = {
        'data-label': /^h[1-6]$/.test(block.tagName) ? 'Überschrift' : labels[block.tagName] || 'Abschnitt',
        'data-language': language,
        'data-before': before && [before.start.offset, before.end.offset].join(','),
        'data-after': after && [after.start.offset, after.end.offset].join(','),
      }
      element.children = [block]
    })
  }
}

export function asRange(value: unknown): Selection | undefined {
  if (typeof value !== 'string' || !/^\d+,\d+$/.test(value)) return
  const [start, end] = value.split(',').map(Number)
  return { start, end }
}

export function toggleMarkdownTask(source: string, start: number) {
  const marker = /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\]/.exec(source.slice(start))
  if (!marker) return source
  const at = start + marker[0].length - 2
  return source.slice(0, at) + (marker[1] === ' ' ? 'x' : ' ') + source.slice(at + 1)
}
