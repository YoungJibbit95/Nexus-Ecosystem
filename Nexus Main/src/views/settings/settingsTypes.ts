import type { Theme } from "../../store/themeStore";

export type ModuleId =
  | "appearance"
  | "accessibility"
  | "panel"
  | "layout"
  | "motion"
  | "editor"
  | "account"
  | "workspace";

export type RendererMode = Theme["glassmorphism"]["panelRenderer"];
export type GlowRendererMode = Theme["glassmorphism"]["glowRenderer"];

export type ExperiencePreset = {
  id: "focus" | "balanced" | "studio" | "performance" | "cinematic";
  title: string;
  desc: string;
  apply: (theme: Theme) => void;
};
