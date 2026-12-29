import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export function NotesMenu({ label, icon, compact = false, children }: {
  label: string; icon: React.ReactNode; compact?: boolean; children: React.ReactNode | (() => React.ReactNode);
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return <details ref={menu} className="nx-notes-menu" onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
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
