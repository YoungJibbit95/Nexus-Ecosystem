import type { ModuleId } from './settingsTypes'

const syncTerms = 'sync synchronisieren synchronisierung abgleich abgleichen'

export const MODULES: {
  id: ModuleId
  group: string
  title: string
  terms: string
}[] = [
  { id: 'account', group: 'Verbindungen', title: 'Nexus-Konto & Cloud',
    terms: 'anmelden login abmelden logout cloud profil e-mail benutzer passwort workspace geräte freigaben ' + syncTerms },
  { id: 'dots', group: 'Verbindungen', title: 'ChatGPT Dots',
    terms: 'gpt openai assistent dotmail auftrag übergabe nachricht e-mail ki' },
  { id: 'personal', group: 'Verbindungen', title: 'Persönliches ChatGPT',
    terms: 'gpt openai assistent konto tarif abo pro anmelden personal agent terminal ki' },
  { id: 'apple', group: 'Verbindungen', title: 'Apple Kalender & Erinnerungen',
    terms: 'icloud ios zugriff berechtigung eventkit termine aufgaben reminders export ' + syncTerms },
  { id: 'appearance', group: 'Personalisieren', title: 'Farben & Schrift',
    terms: 'design erscheinungsbild anzeigen darstellung akzentfarbe hell dunkel kontrast schriftart schriftgröße barrierefreiheit' },
  { id: 'layout', group: 'Personalisieren', title: 'Layout & Hintergrund',
    terms: 'navigation leiste favoriten toolbar dichte abstand glas weichzeichnen unschärfe blur lichtschein glow lichtstärke verlauf gradient radius rahmen seitenleiste schatten desktop' },
  { id: 'motion', group: 'Personalisieren', title: 'Bewegung & Effekte',
    terms: 'animationen geschwindigkeit reduzieren übergänge profil energie sparen' },
  { id: 'editor', group: 'Personalisieren', title: 'Notizen & Editor',
    terms: 'code automatisch speichern autosave intervall zeilenumbruch zeilennummern zeilenhöhe schriftgröße tabulator' },
  { id: 'presets', group: 'Personalisieren', title: 'Designvorlagen',
    terms: 'presets speichern laden löschen theme farben bibliothek fokus ausgewogen kino' },
  { id: 'transfer', group: 'Daten & Hilfe', title: 'Import & Export',
    terms: 'sicherung datei json theme design einstellungen übertragen teilen' },
  { id: 'workspace', group: 'Daten & Hilfe', title: 'Workspace, Hilfe & Zurücksetzen',
    terms: 'einführung starten tour onboarding walkthrough dashboard widgets heute spotlight suche verlauf terminal layout farben bewegung löschen reset workspace' },
]

const normalize = (text: string) => text.toLocaleLowerCase('de-DE')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')

export function settingsMatcher(query: string) {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean)
  return (text: string) => {
    const terms = normalize(text)
    // Keep an explicit Nexus Cloud search separate from Apple's iCloud.
    return words.every(word => word === 'cloud' ? /\bcloud\b/.test(terms) : terms.includes(word))
  }
}

export function findSettings(query: string, personalAvailable: boolean) {
  const matches = settingsMatcher(query)
  return MODULES.filter(item => (item.id !== 'personal' || personalAvailable) &&
    matches([item.title, item.group, item.terms].join(' ')))
}
