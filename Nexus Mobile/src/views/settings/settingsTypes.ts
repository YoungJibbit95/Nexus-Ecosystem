import type { Theme } from '../../store/themeStore'

export type ModuleId = 'account' | 'personal' | 'dots' | 'apple' | 'appearance' | 'layout' | 'motion' | 'editor' | 'presets' | 'transfer' | 'workspace'

export type ExperiencePreset = {
  id: 'focus' | 'balanced' | 'cinematic'
  title: string
  desc: string
  apply: (theme: Theme) => void
}

export type Confirmation = {
  title: string
  message: string
  action: string
  run: () => void
}

export type PanelActions = {
  notify: (message: string) => void
  confirm: (request: Confirmation) => void
}
