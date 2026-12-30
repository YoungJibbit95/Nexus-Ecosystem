// Handle before history, replay and macro recording. The terminal must never
// interpret arguments as a chat draft or send them on behalf of the user.
export function agentTerminalCommand(raw: string, replay = false) {
  const cmd = raw.trim().replace(/^\/+/, '').trimStart()
  if (!/^agent\b/i.test(cmd)) return undefined
  if (replay) return 'manual'
  return cmd.toLowerCase() === 'agent' ? 'open' : 'usage'
}

export const agentHelp = 'agent · Agentenchat öffnen (Esc zurück)'
export const agentHint = {
  manual: 'Öffne den Agentenchat direkt mit „agent“. Makros können ihn nicht starten.',
  usage: 'Gib nur „agent“ ein. Deine Nachricht schreibst du danach im Chat.',
}
