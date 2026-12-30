import {
  ArrowLeftRight, CalendarDays, CircleUserRound, LayoutGrid, MessageCircle, Palette, PenLine, Sparkles, SwatchBook, Wrench,
  type LucideIcon,
} from 'lucide-react'
import { applyMotionProfile, type MotionProfile } from '../../lib/motionEngine'
import type { ExperiencePreset, ModuleId } from './settingsTypes'

export const MODULE_ICONS: Record<ModuleId, LucideIcon> = {
  account: CircleUserRound, dots: Sparkles, personal: MessageCircle, apple: CalendarDays,
  appearance: Palette, layout: LayoutGrid, motion: Sparkles, editor: PenLine,
  presets: SwatchBook, transfer: ArrowLeftRight, workspace: Wrench,
}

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
