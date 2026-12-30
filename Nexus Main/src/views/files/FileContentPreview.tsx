import React, { memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

// A library preview does not load embedded resources, follow links or run note widgets.
const components: Components = {
  a: ({children}) => <span className="fl-reference">{children}</span>,
  img: ({alt}) => <span className="fl-reference">[Bild{alt ? ' · ' + alt : ''}]</span>,
  table: ({children}) => <div className="fl-table"><table>{children}</table></div>,
  input: ({checked}) => <span aria-label={checked ? 'Erledigt' : 'Offen'}>{checked ? '☑' : '☐'}</span>,
}
const plugins = [remarkGfm]

export const FileContentPreview = memo(function FileContentPreview({content}: {content: string}) {
  return <article className="fl-reading" aria-label="Inhalt">
    <ReactMarkdown skipHtml components={components} remarkPlugins={plugins}>{content}</ReactMarkdown>
  </article>
})
