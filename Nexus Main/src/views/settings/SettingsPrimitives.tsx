import React from "react";
import { GLOBAL_FONTS, PRESETS, PRESET_DETAILS, PRESET_PREVIEWS, useTheme } from "../../store/themeStore";
import { hexToRgb } from "../../lib/utils";
import { useSavedThemes } from "./savedThemes";
import type { ThemeTransferPayload } from "./themeTransfer";

export function ModuleCard({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="nx-settings-module-card"
      style={{
        borderRadius: "var(--nx-panel-radius, 16px)",
        border: "1px solid var(--nx-v6-line-soft, rgba(255,255,255,0.1))",
        background:
          "linear-gradient(180deg, rgba(255,255,255,0.048), rgba(255,255,255,0.012)), var(--nx-panel-bg, rgba(255,255,255,0.028))",
        backdropFilter: "blur(var(--nx-settings-card-blur, 14px)) saturate(150%)",
        WebkitBackdropFilter: "blur(var(--nx-settings-card-blur, 14px)) saturate(150%)",
        padding: "14px 14px 12px",
        marginBottom: 12,
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: "-0.01em" }}>
        {title}
      </div>
      {desc ? (
        <div style={{ fontSize: 11, opacity: 0.68, marginTop: 2 }}>{desc}</div>
      ) : null}
      <div style={{ marginTop: 10 }}>{children}</div>
    </div>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
        gap: 10,
      }}
    >
      {children}
    </div>
  );
}

const clampFinite = (
  value: unknown,
  min: number,
  max: number,
  fallback: number,
) => {
  const next = Number(value);
  if (!Number.isFinite(next)) return fallback;
  return Math.max(min, Math.min(max, next));
};

const optionNames: Record<string,string> = {
  default:"Standard", floating:"Schwebend", minimal:"Minimal", rail:"Symbole", hidden:"Ausgeblendet",
  left:"Links", right:"Rechts", top:"Oben", bottom:"Unten", comfortable:"Komfortabel", compact:"Kompakt",
  spacious:"Luftig", dark:"Dunkel", light:"Hell", fade:"Einblenden", slide:"Gleiten", scale:"Skalieren",
};

export function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: string;
  options: Array<string | { value: string; label: string; previewFont?: string }>;
  onChange: (value: string) => void;
}) {
  const t = useTheme();
  const rgb = hexToRgb(t.accent);
  const id = React.useId();
  const labelId = label ? id : undefined;
  const normalizedOptions = options.map((rawOption) =>
    typeof rawOption === "string"
      ? { value: rawOption, label: optionNames[rawOption] ?? rawOption }
      : rawOption,
  );
  const selectedIndex = normalizedOptions.findIndex(
    (option) => option.value === value,
  );
  const activeIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const group = React.useRef<HTMLDivElement>(null);
  const selectByIndex = (index: number) => {
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[index]?.focus();
    const option = normalizedOptions[index];
    if (option) onChange(option.value);
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (normalizedOptions.length === 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      selectByIndex((activeIndex + 1) % normalizedOptions.length);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      selectByIndex(
        (activeIndex - 1 + normalizedOptions.length) %
          normalizedOptions.length,
      );
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      selectByIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      selectByIndex(normalizedOptions.length - 1);
    }
  };

  return (
    <div>
      {label ? (
        <div id={labelId} style={{ fontSize: 11, opacity: 0.72, marginBottom: 6 }}>
          {label}
        </div>
      ) : null}
      <div
        ref={group}
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={handleKeyDown}
        style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
      >
        {normalizedOptions.map((option, index) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active || (selectedIndex < 0 && index === 0) ? 0 : -1}
              onClick={() => onChange(option.value)}
              style={{
                padding: "6px 10px",
                borderRadius: 10,
                border: `1px solid ${active ? `rgba(${rgb},0.4)` : "rgba(255,255,255,0.12)"}`,
                background: active
                  ? `rgba(${rgb},0.2)`
                  : "rgba(255,255,255,0.04)",
                color: active ? t.accent : "inherit",
                fontSize: 11,
                fontWeight: 700,
                textTransform: "none",
                cursor: "pointer",
                fontFamily: option.previewFont ?? "inherit",
              }}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ThemeLibraryGrid({
  onApply,
  presetNames,
}: {
  onApply: (presetName: string, payload?: Partial<ThemeTransferPayload>) => void;
  presetNames?: string[];
}) {
  const visiblePresets = presetNames ?? PRESETS;
  const savedThemes = useSavedThemes();
  const entries = [
    ...savedThemes.map(theme => ({ name: theme.name, saved: theme })),
    ...visiblePresets.map(name => ({ name, saved: undefined })),
  ];
  return (
    <div
      className="nx-settings-theme-library"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 170px),1fr))",
        gap: 8,
      }}
    >
      {entries.map(({ name, saved }) => {
        const preview = saved ? {
          mode: saved.payload.mode ?? "dark",
          accent: saved.payload.accent ?? "#007AFF",
          accent2: saved.payload.accent2 ?? "#5E5CE6",
          bg: saved.payload.bg ?? "#12141f",
        } : PRESET_PREVIEWS[name] || {
          mode: "dark" as const,
          accent: "#007AFF",
          accent2: "#5E5CE6",
          bg: "#12141f",
        };
        const detail = saved ? {
          emoji: "🎨",
          description: "Dein gespeichertes Theme. Jederzeit wieder auswählen.",
          mood: "Eigenes Theme",
          surface: String(saved.payload.background?.panelBgMode ?? "glass"),
        } : PRESET_DETAILS[name] || {
          emoji: preview.mode === "light" ? "☀️" : "🌙",
          description: "Abgestimmtes Nexus v6 Theme.",
          mood: "v6",
          surface: "glass",
        };
        return (
          <button
            key={saved ? `saved:${saved.id}` : `preset:${name}`}
            aria-label={`Theme auswählen: ${name}`}
            data-saved-theme={saved?.id}
            onClick={() => onApply(name, saved?.payload)}
            style={{
              minHeight: 118,
              borderRadius: 14,
              border: "1px solid rgba(255,255,255,0.12)",
              background: `radial-gradient(90px circle at 12% 10%, color-mix(in srgb, ${preview.accent} 42%, transparent), transparent 68%), radial-gradient(120px circle at 92% 0%, color-mix(in srgb, ${preview.accent2} 30%, transparent), transparent 70%), linear-gradient(135deg, ${preview.bg} 0%, color-mix(in srgb, ${preview.bg} 78%, ${preview.accent} 22%) 100%)`,
              padding: 10,
              textAlign: "left",
              cursor: "pointer",
              display: "grid",
              gap: 8,
              alignContent: "space-between",
              boxShadow:
                preview.mode === "dark"
                  ? "inset 0 1px 0 rgba(255,255,255,0.08), 0 12px 28px rgba(0,0,0,0.18)"
                  : "inset 0 1px 0 rgba(255,255,255,0.7), 0 12px 22px rgba(15,23,42,0.08)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", gap: 6 }}>
                <span
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: 999,
                    background: preview.accent,
                    border: "1px solid rgba(255,255,255,0.35)",
                  }}
                />
                <span
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: 999,
                    background: preview.accent2,
                    border: "1px solid rgba(255,255,255,0.35)",
                  }}
                />
                <span
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: 999,
                    background: preview.bg,
                    border: "1px solid rgba(255,255,255,0.35)",
                  }}
                />
              </div>
              <span style={{ fontSize: 11, color: preview.mode === "light" ? "#24314a" : "#eef2ff" }}>
                {saved ? "Eigenes Theme" : preview.mode === "light" ? "Hell" : "Dunkel"}
              </span>
            </div>
            <div>
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 720,
                  color: preview.mode === "light" ? "#111827" : "#eef2ff",
                }}
              >
                {name}
              </div>
              <div
                style={{
                  marginTop: 4,
                  fontSize: 12,
                  lineHeight: 1.35,
                  color: preview.mode === "light" ? "rgba(17,24,39,0.7)" : "rgba(238,242,255,0.72)",
                }}
              >
                {detail.description}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function FontLibrary({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 220px),1fr))",
        gap: 8,
      }}
    >
      {GLOBAL_FONTS.map((font) => {
        const active = value === font.value;
        return (
          <button
            key={font.value}
            onClick={() => onChange(font.value)}
            style={{
              borderRadius: 12,
              border: `1px solid ${active ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.12)"}`,
              background: active
                ? "rgba(255,255,255,0.14)"
                : "rgba(255,255,255,0.04)",
              padding: "10px 11px",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 800,
                fontFamily: font.value,
              }}
            >
              {font.label}
            </div>
            <div
              style={{
                marginTop: 3,
                fontSize: 13,
                opacity: 0.82,
                fontFamily: font.value,
              }}
            >
              Nexus Workspace Aa Bb Cc 123
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  label,
  checked,
  desc,
  onChange,
}: {
  label: string;
  checked: boolean;
  desc?: string;
  onChange: (next: boolean) => void;
}) {
  const t = useTheme();
  return (
    <button
      type="button"
      className="nx-setting-switch"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{
        width: "100%",
        textAlign: "left",
        borderRadius: "min(var(--nx-panel-radius, 12px), 14px)",
        border: `1px solid ${checked ? `rgba(${hexToRgb(t.accent)},.36)` : "var(--nx-v6-line)"}`,
        background: checked
          ? `rgba(${hexToRgb(t.accent)},0.16)`
          : "rgba(255,255,255,0.03)",
        padding: "10px 11px",
        cursor: "pointer",
      }}
    >
      <span>{label}{desc && <small>{desc}</small>}</span>
      <span className="nx-setting-thumb" aria-hidden="true" />
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const t = useTheme();
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) && max > safeMin ? max : safeMin + 1;
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const safeValue = clampFinite(value, safeMin, safeMax, safeMin);
  const [draft,setDraft] = React.useState<string | null>(null);
  const cancel = React.useRef(false);
  const commit = () => {
    if (!cancel.current && draft?.trim()) {
      const typed = clampFinite(draft.replace(",", "."), safeMin, safeMax, safeValue);
      const stepped = safeMin + Math.round((typed - safeMin) / safeStep) * safeStep;
      const next = clampFinite(Number(stepped.toFixed(8)), safeMin, safeMax, safeValue);
      if (next !== safeValue) onChange(next);
    }
    cancel.current = false;
    setDraft(null);
  };
  const pct = ((safeValue - safeMin) / (safeMax - safeMin)) * 100;
  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <label className="nx-setting-number">
          <span>{label}</span>
          <input type="text" inputMode="decimal" aria-label={label + " als Zahl"}
            value={draft ?? String(Number(safeValue.toFixed(8))).replace(".", ",")}
            onFocus={event => event.currentTarget.select()}
            onChange={event => setDraft(event.target.value)} onBlur={commit}
            title={`${safeMin} bis ${safeMax} ${unit}`}
            onKeyDown={event => {
              if (event.key !== "Escape" && event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              cancel.current = event.key === "Escape";
              event.currentTarget.blur();
            }} />
          {unit}
        </label>
      </div>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={`${safeValue}${unit}`}
        min={safeMin}
        max={safeMax}
        step={safeStep}
        value={safeValue}
        onChange={(event) =>
          onChange(clampFinite(event.target.value, safeMin, safeMax, safeValue))
        }
        style={{
          width: "100%",
          height: 28,
          borderRadius: 999,
          appearance: "none",
          background: `linear-gradient(to right, ${t.accent} ${pct}%, var(--nx-v6-line) ${pct}%) center / 100% 5px no-repeat`,
          outline: "none",
        }}
      />
    </div>
  );
}
