import React from 'react'
import { ArrowLeftRight, Pin } from 'lucide-react'
import { applyMotionProfile } from '../../lib/motionEngine'
import { GLOBAL_FONTS, useTheme, type Theme } from '../../store/themeStore'
import { MOTION_PROFILES } from './settingsConstants'
import { Action, Choice, Group, Slider, Toggle } from './SettingsPrimitives'
import type { ModuleId } from './settingsTypes'

const fonts = Object.fromEntries(GLOBAL_FONTS.map(font =>
  [font.value, font.value === 'system-ui' ? 'Systemschrift' : font.label]))
const codeFonts = Object.fromEntries(['monospace', 'Fira Code', 'Menlo', 'Consolas', 'JetBrains Mono', 'Source Code Pro', 'Monaco']
  .map(font => [font, font]))

function Appearance({ t }: { t: Theme }) {
  return <>
    <Group title="Darstellung">
      <Toggle label="Dunkelmodus" checked={t.mode === 'dark'} onChange={next => t.setMode(next ? 'dark' : 'light')} />
      {(['accent', 'accent2'] as const).map(key =>
        <label key={key} className="ns-row">
          <span>{key === 'accent' ? 'Akzentfarbe' : 'Zweite Farbe'}<small>{t[key]}</small></span>
          <input type="color" value={t[key]} onChange={event => t.setColors({ [key]: event.target.value })} />
        </label>)}
      <Action icon={ArrowLeftRight} label="Farben tauschen" onClick={() => t.setColors({ accent: t.accent2, accent2: t.accent })} />
    </Group>
    <Group title="Lesbarkeit">
      <Choice label="Schriftart" value={t.globalFont} options={fonts} onChange={t.setGlobalFont} />
      <Slider label="Schriftgröße" value={t.qol.fontSize} min={12} max={18} unit=" px" onChange={fontSize => t.setQOL({ fontSize })} />
      <Toggle label="Kontrast erhöhen" checked={t.qol.highContrast} onChange={highContrast => t.setQOL({ highContrast })} />
      <Toggle label="Akzentkontrast automatisch anpassen" checked={t.qol.autoAccentContrast ?? true}
        onChange={autoAccentContrast => t.setQOL({ autoAccentContrast })} />
    </Group>
  </>
}

function DesktopLayout({ t }: { t: Theme }) {
  return <details className="ns-advanced">
    <summary>Desktop & große Bildschirme</summary>
    <Group title="Seitenleiste" note="Diese Optionen betreffen die Ansicht mit Seitenleiste.">
      <Choice label="Stil" value={t.sidebarStyle} onChange={t.setSidebarStyle}
        options={{ default: 'Standard', floating: 'Schwebend', minimal: 'Minimal', rail: 'Schmal', hidden: 'Ausgeblendet' }} />
      <Choice label="Position" value={t.sidebarPosition} onChange={t.setSidebarPosition} options={{ left: 'Links', right: 'Rechts' }} />
      <Slider label="Breite" value={t.sidebarWidth} min={64} max={380} step={4} unit=" px" onChange={t.setSidebarWidth} />
      <Toggle label="Beschriftungen" checked={t.sidebarLabels} onChange={t.setSidebarLabels} />
      <Toggle label="Automatisch ausblenden" checked={t.qol.sidebarAutoHide} onChange={t.setSidebarAutoHide} />
      <Slider label="Unschärfe" value={t.blur.sidebarBlur} min={4} max={40} unit=" px" onChange={sidebarBlur => t.setBlur({ sidebarBlur })} />
    </Group>
    <Group title="Werkzeugleiste">
      <Toggle label="Werkzeugleiste anzeigen" checked={t.toolbar.visible} onChange={visible => t.setToolbar({ visible })} />
      <Choice label="Darstellung" value={t.toolbar.toolbarMode} onChange={toolbarMode => t.setToolbar({ toolbarMode })}
        options={{ island: 'Insel', 'full-width': 'Ganze Breite', spotlight: 'Spotlight' }} />
      <Choice label="Position" value={t.toolbar.position} options={{ top: 'Oben', bottom: 'Unten' }}
        onChange={position => t.setToolbar({ position })} />
      <Choice label="Form" value={t.toolbar.mode} options={{ pill: 'Abgerundet', 'full-width': 'Durchgehend' }}
        onChange={mode => t.setToolbar({ mode })} />
      <Toggle label="Kurzinfos" checked={t.qol.showTooltips} onChange={showTooltips => t.setQOL({ showTooltips })} />
      <Toggle label="Schnellaktionen" checked={t.qol.quickActions} onChange={quickActions => t.setQOL({ quickActions })} />
    </Group>
  </details>
}

function Layout({ t }: { t: Theme }) {
  const glass = t.glassmorphism
  return <>
    <Group title="Navigation">
      <Action icon={Pin} label="Leiste anpassen" hint="Bis zu drei Favoriten auswählen" next
        onClick={() => window.dispatchEvent(new CustomEvent('nx-open-mobile-pins'))} />
    </Group>
    <Group title="Darstellung">
      <Choice label="Abstände" value={t.qol.panelDensity} options={{ compact: 'Kompakt', comfortable: 'Normal', spacious: 'Großzügig' }}
        onChange={panelDensity => t.setQOL({ panelDensity })} />
      <Choice label="Hintergrund" value={t.background.mode} onChange={t.setBackgroundMode}
        options={{ solid: 'Einfarbig', gradient: 'Verlauf', 'animated-gradient': 'Animierter Verlauf', mesh: 'Farbnetz', aurora: 'Polarlicht', noise: 'Körnung' }} />
    </Group>
    <details className="ns-advanced">
      <summary>Flächen & Glaseffekte</summary>
      <Group title="Flächen" note="Im Stromsparmodus und bei hoher Gerätetemperatur pausieren die Glaseffekte und der Lichtschein.">
        <Toggle label="Lichtschein am aktiven Tab" checked={t.glow.mode !== 'off'}
          onChange={enabled => t.setGlow({ mode: enabled ? 'outline' : 'off' })} />
        {t.glow.mode !== 'off' && <Slider label="Lichtstärke" value={t.glow.intensity} min={0} max={1} step={0.05}
          onChange={intensity => t.setGlow({ intensity })} />}
        <Slider label="Eckenradius" value={t.visual.panelRadius} min={0} max={32} unit=" px" onChange={panelRadius => t.setVisual({ panelRadius })} />
        <Slider label="Schatten" value={t.visual.shadowDepth} min={0} max={1} step={0.05} onChange={shadowDepth => t.setVisual({ shadowDepth })} />
        <Choice label="Glaseffekt" value={glass.panelRenderer} onChange={panelRenderer => t.setGlassmorphism({ panelRenderer })}
          options={{ blur: 'Weichzeichner', 'fake-glass': 'Einfache Tönung', 'glass-shader': 'Shader (experimentell)' }} />
        {glass.panelRenderer === 'blur' && <>
          <Toggle label="Glas in der Navigation" checked={glass.frostedGlass}
            onChange={frostedGlass => t.setGlassmorphism({ frostedGlass })} />
          {glass.frostedGlass && <Slider label="Unschärfe" value={Math.min(8, t.blur.panelBlur)} min={0} max={8} unit=" px"
            onChange={panelBlur => t.setBlur({ panelBlur })} />}
        </>}
        {glass.panelRenderer === 'fake-glass' && <>
          <Slider label="Deckkraft des Randes" value={glass.borderOpacity} min={0.05} max={0.6} step={0.01}
            onChange={borderOpacity => t.setGlassmorphism({ borderOpacity })} />
          <Slider label="Tönung" value={glass.tintOpacity ?? 0.04} min={0} max={0.3} step={0.01}
            onChange={tintOpacity => t.setGlassmorphism({ tintOpacity })} />
        </>}
        {glass.panelRenderer === 'glass-shader' && <>
          <Slider label="Glastiefe" value={glass.glassDepth} min={0.2} max={2} step={0.05}
            onChange={glassDepth => t.setGlassmorphism({ glassDepth })} />
          <Slider label="Sättigung" value={glass.saturation} min={90} max={260} step={5} unit=" %"
            onChange={saturation => t.setGlassmorphism({ saturation })} />
          <Toggle label="Reflexion" checked={glass.reflectionLine} onChange={reflectionLine => t.setGlassmorphism({ reflectionLine })} />
        </>}
      </Group>
    </details>
    <DesktopLayout t={t} />
  </>
}

function Motion({ t }: { t: Theme }) {
  return <>
    <Group title="Bedienung" note="Die Systemeinstellung für reduzierte Bewegung hat Vorrang.">
      <Toggle label="Bewegung reduzieren" checked={t.qol.reducedMotion} onChange={reducedMotion => t.setQOL({ reducedMotion })} />
    </Group>
    <Group title="Animationsprofil">
      {MOTION_PROFILES.map(profile => <Action key={profile.id} label={profile.label} hint={profile.desc}
        selected={(t.qol.motionProfile ?? 'balanced') === profile.id}
        onClick={() => applyMotionProfile(t, profile.id)} />)}
    </Group>
    <details className="ns-advanced">
      <summary>Übergänge anpassen</summary>
      <Group title="Effekte">
        <Slider label="Tempo" value={t.visual.animationSpeed} min={0.7} max={1.7} step={0.05} unit="×"
          onChange={animationSpeed => t.setVisual({ animationSpeed })} />
        <Choice label="Einblenden" value={t.animations.entranceStyle} onChange={entranceStyle => t.setAnimations({ entranceStyle })}
          options={{ fade: 'Überblenden', slide: 'Schieben', scale: 'Vergrößern', bounce: 'Federn', flip: 'Drehen' }} />
        <Toggle label="Seitenübergänge" checked={t.animations.pageTransitions} onChange={pageTransitions => t.setAnimations({ pageTransitions })} />
        <Toggle label="Welleneffekt beim Tippen" checked={t.animations.rippleClick} onChange={rippleClick => t.setAnimations({ rippleClick })} />
        <Toggle label="Anheben bei Mauszeiger" checked={t.animations.hoverLift} onChange={hoverLift => t.setAnimations({ hoverLift })} />
      </Group>
    </details>
  </>
}

function Editor({ t }: { t: Theme }) {
  const size = Math.max(16, t.notes.fontSize)
  return <>
    <Group title="Speichern">
      <Toggle label="Automatisch speichern" checked={t.editor.autosave} onChange={autosave => t.setEditor({ autosave })} />
      {t.editor.autosave && <Slider label="Intervall" value={t.editor.autosaveInterval / 1000} min={0.5} max={10}
        step={0.1} unit=" s" onChange={seconds => t.setEditor({ autosaveInterval: Math.round(seconds * 1000) })} />}
    </Group>
    <Group title="Notizen">
      <p className="ns-example" style={{ fontFamily: t.notes.fontFamily, fontSize: size, lineHeight: t.notes.lineHeight }}>
        Heute<br/>Eine Idee festhalten.
      </p>
      <Choice label="Schriftart" value={t.notes.fontFamily} options={{ ...fonts, ...codeFonts }} onChange={fontFamily => t.setNotes({ fontFamily })} />
      <Slider label="Schriftgröße" value={size} min={16} max={30} unit=" px" onChange={fontSize => t.setNotes({ fontSize })} />
      <Slider label="Zeilenhöhe" value={t.notes.lineHeight} min={1} max={3} step={0.1} onChange={lineHeight => t.setNotes({ lineHeight })} />
    </Group>
    <Group title="Editor">
      <Toggle label="Zeilen umbrechen" checked={t.editor.wordWrap} onChange={wordWrap => t.setEditor({ wordWrap })} />
      <Toggle label="Zeilennummern" hint="In Notizen ohne Zeilenumbruch sichtbar" checked={t.editor.lineNumbers}
        onChange={lineNumbers => t.setEditor({ lineNumbers })} />
      <Slider label="Tabulatorbreite" value={t.editor.tabSize} min={2} max={8} onChange={tabSize => t.setEditor({ tabSize })} />
    </Group>
    <details className="ns-advanced">
      <summary>Code-Editor</summary>
      <Group title="Code">
        <Choice label="Schriftart" value={t.editor.fontFamily} options={codeFonts} onChange={fontFamily => t.setEditor({ fontFamily })} />
        <Slider label="Schriftgröße" value={t.editor.fontSize} min={10} max={30} unit=" px" onChange={fontSize => t.setEditor({ fontSize })} />
        <Toggle label="Minikarte" checked={t.editor.minimap} onChange={minimap => t.setEditor({ minimap })} />
        <Toggle label="Cursor animieren" checked={t.editor.cursorAnimation} onChange={cursorAnimation => t.setEditor({ cursorAnimation })} />
      </Group>
    </details>
  </>
}

export function SettingsModulePanels({ page }: { page: ModuleId }) {
  const t = useTheme()
  switch (page) {
    case 'appearance': return <Appearance t={t}/>
    case 'layout': return <Layout t={t}/>
    case 'motion': return <Motion t={t}/>
    case 'editor': return <Editor t={t}/>
    default: return null
  }
}
