import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export function NotesMenu({ label, icon, compact = false, disabled = false, children }: {
  label: string; icon: React.ReactNode; compact?: boolean; disabled?: boolean; children: React.ReactNode | (() => React.ReactNode);
}) {
  const id = useId();
  const focusOnOpen = useRef<"first" | "last" | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (disabled) {
      focusOnOpen.current = null;
      setOpen(false);
    }
  }, [disabled]);
  useLayoutEffect(() => {
    const trigger = menu.current;
    const panel = trigger?.querySelector<HTMLElement>(".nx-notes-menu-items");
    const parent = trigger?.closest<HTMLElement>(".nx-notes-main");
    if (!open || !trigger || !panel || !parent) return;
    const fit = () => {
      const area = parent.getBoundingClientRect();
      const bounds = trigger.getBoundingClientRect();
      const width = Math.max(0, Math.min(316, area.width - 12, window.innerWidth - 12));
      const left = Math.max(area.left + 6, Math.min(bounds.left, area.right - width - 6, window.innerWidth - width - 6));
      panel.style.width = width + "px";
      panel.style.left = (left - bounds.left) + "px";
      panel.style.right = "auto";
      panel.style.maxHeight = Math.max(72, Math.min(area.bottom, window.innerHeight) - bounds.bottom - 16) + "px";
    };
    fit();
    const jump = focusOnOpen.current;
    focusOnOpen.current = null;
    if (jump) {
      const items = panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      items[jump === "first" ? 0 : items.length - 1]?.focus({ preventScroll: true });
      panel.scrollTop = jump === "first" ? 0 : panel.scrollHeight;
    }
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    observer.observe(trigger);
    const header = trigger.closest("header");
    if (header) observer.observe(header);
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  if (disabled) {
    return <button type="button" className="nx-notes-button" disabled aria-label={label}
      title="Keine Überschriften oder Verweise in dieser Notiz">{icon}</button>;
  }
  return <details ref={menu} className="nx-notes-menu" onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
    const root = event.currentTarget;
    if (event.key === "Escape" && root.open) {
      event.preventDefault();
      event.stopPropagation();
      root.open = false;
      root.querySelector("summary")?.focus();
      return;
    }
    const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    if (!arrow && !(root.open && (event.key === "Home" || event.key === "End"))) return;
    event.preventDefault();
    event.stopPropagation();
    const forward = event.key === "ArrowDown" || event.key === "Home";
    if (!root.open || !open) {
      focusOnOpen.current = forward ? "first" : "last";
      root.open = true;
      return;
    }
    const items = Array.from(root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = items.findIndex(item => item === document.activeElement);
    const next = index === -1 || !arrow
      ? (forward ? 0 : items.length - 1)
      : (index + (forward ? 1 : -1) + items.length) % items.length;
    items[next]?.focus({ preventScroll: true });
    items[next]?.scrollIntoView({ block: "nearest" });
  }}>
    <summary className="nx-notes-button" title={label} aria-label={label} aria-controls={id}>
      {icon}{!compact && <><span>{label}</span><ChevronDown size={13} className="nx-notes-menu-chevron" /></>}
    </summary>
    <div id={id} role="group" aria-label={label} className="nx-notes-menu-items" onClick={event => {
      if (!(event.target as Element).closest("button") || !menu.current) return;
      menu.current.open = false;
      // Preserve focus already moved by the action (editor, search or dialog).
      if (menu.current.contains(document.activeElement) || document.activeElement === document.body) {
        menu.current.querySelector("summary")?.focus({ preventScroll: true });
      }
    }}>{open && (typeof children === "function" ? children() : children)}</div>
  </details>;
}
