import { createReadStream } from 'node:fs'
import { assistantDraftInstructions, ASSISTANT_DRAFT_MAX_BYTES, parseAssistantDraft } from '../packages/nexus-core/src/assistant-planning/draft.ts'

const [action, file, ...extra] = process.argv.slice(2)
try {
  if (action === 'instructions' && !file) {
    console.log(assistantDraftInstructions())
  } else if (action === 'validate' && file && !extra.length) {
    let length = 0
    const chunks = []
    for await (const chunk of createReadStream(file)) {
      length += chunk.length
      if (length > ASSISTANT_DRAFT_MAX_BYTES) throw new Error('Die Datei darf höchstens 256 KiB groß sein.')
      chunks.push(chunk)
    }
    const draft = parseAssistantDraft(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
    const sections = ['notes', 'tasks', 'reminders', 'events', 'blocks', 'canvases']
    console.log(JSON.stringify({ valid: true, entries: Object.fromEntries(sections.map(key => [key, draft[key]?.length ?? 0])) }))
  } else {
    throw new Error('Aufruf: nexus-assistant-planning.mjs instructions | validate <Datei>')
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
