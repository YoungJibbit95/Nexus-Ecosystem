import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FileContentPreview } from './FileContentPreview.tsx'

const render = content => renderToStaticMarkup(createElement(FileContentPreview, { content }))

test('preview retains complete long notes and formats GFM', () => {
  const html = render('# Entwurf\n\n**Offen**\n\n- [x] Testen\n\n' + 'Projekt '.repeat(400) + 'bis zum letzten Wort')
  assert.match(html, /<h1>Entwurf<\/h1>/)
  assert.match(html, /<strong>Offen<\/strong>/)
  assert.match(html, /Erledigt/)
  assert.match(html, /bis zum letzten Wort/)
})

test('links and images retain labels without network or navigation targets', () => {
  const html = render('[Dokument](https://example.invalid/) ![Karte](https://example.invalid/map.png)\n\n<img src="https://example.invalid/test">\n\n<script>alert(1)</script>')
  assert.match(html, /Dokument/)
  assert.match(html, /Karte/)
  assert.doesNotMatch(html, /<a\b|<img|<script|example\.invalid|alert\(1\)/)
})
