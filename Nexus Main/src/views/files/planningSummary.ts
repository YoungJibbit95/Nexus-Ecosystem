// The file library includes code. Calendar entries live in the project tree.
export function planningSummary(events: number, blocks: number) {
  return [
    events ? `${events} ${events === 1 ? 'Termin' : 'Termine'}` : '',
    blocks ? `${blocks} ${blocks === 1 ? 'Fokuszeit' : 'Fokuszeiten'}` : '',
  ].filter(Boolean).join(' und ')
}
