import React from 'react'
import { NexusMarkdown } from '../../components/NexusMarkdown'
import { useTheme } from '../../store/themeStore'
import { NexusCodeBlock, NexusInlineCode } from '../notes/NotesMagicKit'

// Help examples must not fetch external images or create linked entities.
export default function ExamplePreview({ content }: { content: string }) {
  const accent = useTheme(theme => theme.accent)
  return <NexusMarkdown content={content} className="nm-preview" components={{
    img: ({ alt }) => <em>{alt || 'Bild'}</em>,
    a: ({ children }) => <strong>{children}</strong>,
    code({ className, children }) {
      if (!className) return <NexusInlineCode accent={accent}>{children}</NexusInlineCode>
      const lines = String(children).trim().split('\n')
      if (className === 'language-nexus-task' || className === 'language-nexus-reminder') {
        return <div><small>{className.endsWith('task') ? 'Aufgabe' : 'Erinnerung'}</small>
          <h3>{lines[0].split('|')[0]}</h3><p>{lines.slice(1).join(' ')}</p></div>
      }
      if (className === 'language-nexus-card') return <div>{lines.join(' ').split('|').slice(1).join(' · ')}</div>
      return <NexusCodeBlock className={className} accent={accent}>{children}</NexusCodeBlock>
    },
  }} />
}
