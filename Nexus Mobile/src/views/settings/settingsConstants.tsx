import {
  ArrowLeftRight, CalendarDays, CircleUserRound, LayoutGrid, Palette, PenLine, Sparkles, SwatchBook, Wrench,
  type LucideIcon,
} from 'lucide-react'
import { applyMotionProfile, type MotionProfile } from '../../lib/motionEngine'
import type { ExperiencePreset, ModuleId } from './settingsTypes'

export const MODULES: {
  id: ModuleId
  group: string
  icon: LucideIcon
  title: string
  terms: string
}[] = [
  { id: 'account', group: 'Verbindungen', icon: CircleUserRound, title: 'Nexus-Konto',
    terms: 'anmelden login abmelden logout cloud profil e-mail benutzer passwort' },
  { id: 'dots', group: 'Verbindungen', icon: Sparkles, title: 'ChatGPT Dots',
    terms: 'gpt openai assistent dotmail auftrag übergabe nachricht e-mail ki' },
  { id: 'apple', group: 'Verbindungen', icon: CalendarDays, title: 'Apple Kalender & Erinnerungen',
    terms: 'icloud ios sync synchronisieren zugriff berechtigung eventkit termine aufgaben reminders' },
  { id: 'appearance', group: 'Personalisieren', icon: Palette, title: 'Farben & Schrift',
    terms: 'design erscheinungsbild anzeigen darstellung akzentfarbe hell dunkel kontrast schriftart schriftgröße barrierefreiheit' },
  { id: 'layout', group: 'Personalisieren', icon: LayoutGrid, title: 'Layout & Hintergrund',
    terms: 'navigation leiste favoriten toolbar dichte abstand glas weichzeichnen unschärfe blur lichtschein glow lichtstärke verlauf gradient radius rahmen seitenleiste schatten desktop' },
  { id: 'motion', group: 'Personalisieren', icon: Sparkles, title: 'Bewegung & Effekte',
    terms: 'animationen geschwindigkeit reduzieren übergänge profil energie sparen' },
  { id: 'editor', group: 'Personalisieren', icon: PenLine, title: 'Notizen & Editor',
    terms: 'code automatisch speichern autosave intervall zeilenumbruch zeilennummern zeilenhöhe schriftgröße tabulator' },
  { id: 'presets', group: 'Personalisieren', icon: SwatchBook, title: 'Designvorlagen',
    terms: 'presets speichern laden löschen theme farben bibliothek fokus ausgewogen kino' },
  { id: 'transfer', group: 'Daten & Hilfe', icon: ArrowLeftRight, title: 'Import & Export',
    terms: 'sicherung datei json theme design einstellungen übertragen teilen' },
  { id: 'workspace', group: 'Daten & Hilfe', icon: Wrench, title: 'Hilfe & Zurücksetzen',
    terms: 'einführung starten tour onboarding walkthrough dashboard widgets heute spotlight suche verlauf terminal layout farben bewegung löschen reset workspace' },
]

export const MOTION_PROFILES: { id: MotionProfile; label: string; desc: string }[] = [
  { id: 'minimal', label: 'Minimal', desc: 'Kaum Bewegung' },
  { id: 'balanced', label: 'Ausgewogen', desc: 'Kurze, dezente Übergänge' },
  { id: 'expressive', label: 'Lebendig', desc: 'Deutliche Reaktionen auf Berührungen' },
  { id: 'cinematic', label: 'Kino', desc: 'Aufwendige Animationen mit mehr Tiefe' },
]

export const EXPERIENCE_PRESETS: ExperiencePreset[] = [
  {
    id: "focus",
    title: "Fokus",
    desc: "Dunkler Modus und weniger Bewegung",
    apply: (t) => {
      t.setMode("dark");
      t.setQOL({
        reducedMotion: true,
        panelDensity: "comfortable",
        quickActions: false,
      });
      t.setAnimations({
        pageTransitions: false,
        hoverLift: false,
        rippleClick: false,
        glowPulse: false,
      });
      t.setGlow({
        mode: "focus",
        intensity: 0.35,
        radius: 14,
        animated: false,
        gradientGlow: false,
      });
      t.setBlur({ panelBlur: 14, sidebarBlur: 14, modalBlur: 18 });
      t.setGlassmorphism({ panelRenderer: "blur", glowRenderer: "css" });
    },
  },
  {
    id: "balanced",
    title: "Ausgewogen",
    desc: "Sanfte Übergänge und mittlere Abstände",
    apply: (t) => {
      t.setQOL({
        reducedMotion: false,
        panelDensity: "comfortable",
        quickActions: true,
      });
      t.setAnimations({
        pageTransitions: true,
        hoverLift: true,
        rippleClick: true,
        glowPulse: false,
      });
      t.setGlow({
        mode: "outline",
        intensity: 0.78,
        radius: 24,
        animated: false,
        gradientGlow: true,
      });
      t.setBlur({ panelBlur: 18, sidebarBlur: 18, modalBlur: 22 });
      t.setGlassmorphism({ panelRenderer: "blur", glowRenderer: "css" });
      applyMotionProfile(t, "balanced");
    },
  },
  {
    id: "cinematic",
    title: "Kino",
    desc: "Mehr Abstand, Leuchteffekte und Animationen",
    apply: (t) => {
      t.setQOL({
        reducedMotion: false,
        panelDensity: "spacious",
        quickActions: true,
      });
      t.setAnimations({
        pageTransitions: true,
        hoverLift: true,
        rippleClick: true,
        glowPulse: true,
      });
      t.setGlow({
        mode: "gradient",
        intensity: 1.08,
        radius: 30,
        animated: true,
        gradientGlow: true,
      });
      t.setBlur({ panelBlur: 24, sidebarBlur: 22, modalBlur: 30 });
      t.setGlassmorphism({
        panelRenderer: "glass-shader",
        glowRenderer: "three",
      });
      applyMotionProfile(t, "cinematic");
    },
  },
];
