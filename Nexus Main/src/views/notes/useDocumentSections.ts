import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { noteSections } from "./notesDocumentSections";
import { useActiveViewCommandScope } from "../../app/ViewCommandScope";

/** Mount only nearby blocks. Keep visited sections mounted so selection and
 * interactive Markdown survive scrolling. Cards have a smaller first page. */
export function useDocumentSections(source: string, surface: "note" | "card") {
  const card = surface === "card";
  const active = useActiveViewCommandScope();
  const sections = useMemo(() => noteSections(source, card ? 480 : 1_800, card), [source, card]);
  const container = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(() => new Set([0]));
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const root = container.current;
    if (!active || !root || !sections || showAll || typeof IntersectionObserver === "undefined") return;
    const revealAll = () => flushSync(() => setShowAll(true));
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,[contenteditable=true]")) return;
      if (["a", "f", "p"].includes(event.key.toLowerCase())) revealAll();
    };
    const observer = new IntersectionObserver(entries => {
      const nearby = entries.filter(entry => entry.isIntersecting);
      if (!nearby.length) return;
      for (const entry of nearby) observer.unobserve(entry.target);
      setShown(previous => {
        const next = new Set(previous);
        for (const { target } of nearby) next.add(Number((target as HTMLElement).dataset.notesSection));
        return next;
      });
    }, {
      root: root.closest(card ? "[data-node-scroll]" : ".nx-notes-document-pane"),
      rootMargin: card ? "120px 0px" : "900px 0px",
    });
    root.querySelectorAll("[data-notes-section]").forEach(node => observer.observe(node));
    window.addEventListener("beforeprint", revealAll);
    window.addEventListener("keydown", onShortcut, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", revealAll);
      window.removeEventListener("keydown", onShortcut, true);
    };
  }, [sections, showAll, card, active]);

  const show = (index: number) => flushSync(() => setShown(previous => new Set(previous).add(index)));
  return { sections, container, shown, showAll, show };
}
