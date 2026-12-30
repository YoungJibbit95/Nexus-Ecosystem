import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export function NotesMenu({ label, icon, compact = false, children }: {
  label: string; icon: React.ReactNode; compact?: boolean; children: React.ReactNode | (() => React.ReactNode);
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const trigger = menu.current;
    const panel = trigger?.querySelector<HTMLElement>(".nx-notes-menu-items");
    const parent = trigger?.closest<HTMLElement>(".nx-notes-main");
    if (!open || !trigger || !panel || !parent) return;
    const fit = () => {
      const area = parent.getBoundingClientRect();
      const bounds = trigger.getBoundingClientRect();
      const width = Math.min(310, Math.max(0, area.width - 16));
      const left = Math.max(area.left + 8, Math.min(bounds.left, area.right - width - 8));
      panel.style.width = width + "px";
      panel.style.left = (left - bounds.left) + "px";
      panel.style.right = "auto";
      panel.style.maxHeight = Math.max(72, Math.min(area.bottom, window.innerHeight) - bounds.bottom - 16) + "px";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    observer.observe(trigger);
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return <details ref={menu} className="nx-notes-menu" onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
    if (event.key !== "Escape" || !menu.current?.open) return;
    event.stopPropagation();
    menu.current.open = false;
    menu.current.querySelector("summary")?.focus();
  }}>
    <summary className="nx-notes-button" title={label} aria-label={label}>
      {icon}{!compact && <><span>{label}</span><ChevronDown size={13} className="nx-notes-menu-chevron" /></>}
    </summary>
    <div className="nx-notes-menu-items" onClick={event => {
      if (!(event.target as Element).closest("button") || !menu.current) return;
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }}>{open && (typeof children === "function" ? children() : children)}</div>
  </details>;
}
