import React from "react";
import {
  Accessibility,
  Wand2,
  LayoutGrid,
  SlidersHorizontal,
  Sparkles,
  Type,
  TerminalSquare,
  Cloud,
} from "lucide-react";
import { applyMotionProfile, type MotionProfile } from "../../lib/motionEngine";
import { ExperiencePreset, ModuleId } from "./settingsTypes";

export const MODULES: {
  id: ModuleId;
  icon: React.ReactNode;
  title: string;
  desc: string;
}[] = [
  {
    id: "appearance",
    icon: <Wand2 size={14} />,
    title: "Farben und Schrift",
    desc: "Themes, Akzent und Schriftart",
  },
  {
    id: "accessibility",
    icon: <Accessibility size={14} />,
    title: "Barrierefreiheit",
    desc: "Kontrast, Text und Bewegung",
  },
  {
    id: "panel",
    icon: <Sparkles size={14} />,
    title: "Fenster und Hintergrund",
    desc: "Glas, Blur, Glow und Hintergrund",
  },
  {
    id: "layout",
    icon: <LayoutGrid size={14} />,
    title: "Layout",
    desc: "Seitenleiste, Toolbar und Abstände",
  },
  {
    id: "motion",
    icon: <SlidersHorizontal size={14} />,
    title: "Bewegung",
    desc: "Ruhig, schnell oder expressiv",
  },
  {
    id: "editor",
    icon: <Type size={14} />,
    title: "Editor und Notizen",
    desc: "Schrift, Zeilen, Speichern",
  },
  {
    id: "account",
    icon: <Cloud size={14} />,
    title: "Konto & Cloud",
    desc: "Sync, ChatGPT und Geräte",
  },
  {
    id: "workspace",
    icon: <TerminalSquare size={14} />,
    title: "Sichern und Zurücksetzen",
    desc: "Backups, Import und Wartung",
  },
];

export const MOTION_PROFILES: { id: MotionProfile; label: string; desc: string }[] = [
  { id: "minimal", label: "Sehr ruhig", desc: "Kaum Bewegung, maximale Konzentration" },
  { id: "balanced", label: "Ausgewogen", desc: "Kurze, dezente Übergänge im Alltag" },
  { id: "expressive", label: "Lebendig", desc: "Mehr Tiefe und spürbare Reaktion" },
  {
    id: "cinematic",
    label: "Showcase",
    desc: "Weiche Bewegungen mit mehr Tiefe und stärkerem Glow",
  },
];

export const EXPERIENCE_PRESETS: ExperiencePreset[] = [
  {
    id: "focus",
    title: "Fokus",
    desc: "Reduziert Bewegung und Glow für konzentrierte Arbeit",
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
      t.setPanelBgMode("solid");
    },
  },
  {
    id: "balanced",
    title: "Nexus Glass",
    desc: "Weiches Farbglas und ruhiger Glow",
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
      t.setPanelBgMode("glass");
      applyMotionProfile(t, "balanced");
    },
  },
  {
    id: "studio",
    title: "🎚️ Studio",
    desc: "Clean für reale Arbeit, Screenshots und QA",
    apply: (t) => {
      t.preset("Studio Neutral");
      t.setQOL({
        reducedMotion: false,
        panelDensity: "comfortable",
        quickActions: true,
      });
      t.setAnimations({
        pageTransitions: true,
        hoverLift: true,
        rippleClick: false,
        glowPulse: false,
      });
      t.setGlow({
        mode: "focus",
        intensity: 0.28,
        radius: 16,
        animated: false,
        gradientGlow: false,
      });
      t.setBlur({ panelBlur: 12, sidebarBlur: 14, modalBlur: 18 });
      t.setGlassmorphism({ panelRenderer: "blur", glowRenderer: "css" });
      t.setPanelBgMode("solid");
      applyMotionProfile(t, "balanced");
    },
  },
  {
    id: "performance",
    title: "Performance",
    desc: "Weniger Effekte für schwächere Geräte und lange Sessions",
    apply: (t) => {
      t.preset("High Contrast Focus");
      t.setQOL({
        reducedMotion: true,
        panelDensity: "compact",
        quickActions: true,
      });
      t.setAnimations({
        pageTransitions: false,
        hoverLift: false,
        rippleClick: false,
        glowPulse: false,
        particleEffects: false,
      });
      t.setGlow({
        mode: "focus",
        intensity: 0.24,
        radius: 12,
        animated: false,
        gradientGlow: false,
      });
      t.setBlur({ panelBlur: 8, sidebarBlur: 8, modalBlur: 12 });
      t.setGlassmorphism({ panelRenderer: "blur", glowRenderer: "css" });
      t.setPanelBgMode("solid");
      applyMotionProfile(t, "minimal");
    },
  },
  {
    id: "cinematic",
    title: "🎬 Cinematic",
    desc: "Starke Tiefe und Glow, bewusst als Showcase",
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
      t.setPanelBgMode("mist");
      applyMotionProfile(t, "cinematic");
    },
  },
];
