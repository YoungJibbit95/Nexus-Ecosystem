type NoteFile = { text: string, title: string } | { error: string }

export async function readNoteFile(file: File): Promise<NoteFile> {
  if (file.size > 16000 || !/[.](md|markdown|txt)$/i.test(file.name)) {
    return { error: 'Wähle eine Markdown- oder Textdatei bis 16 KB.' }
  }
  let bytes: ArrayBuffer
  try {
    bytes = await file.arrayBuffer()
  } catch {
    return { error: 'Die Datei konnte nicht gelesen werden. Prüfe den Dateizugriff und wähle sie erneut aus.' }
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { error: 'Die Zeichenkodierung ist ungültig. Speichere die Datei als UTF-8 und wähle sie erneut aus.' }
  }
  if (!text.trim()) return { error: 'Die Datei ist leer oder enthält nur Leerraum. Wähle eine Datei mit Text.' }
  if (text.includes('\0')) return { error: 'Die Datei enthält unzulässige Nullzeichen. Entferne sie oder speichere den Text als UTF-8.' }
  const title = file.name.replace(/[.][^.]+$/, '').slice(0, 100).trim() || 'Kopie'
  return { text, title }
}
