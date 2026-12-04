import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { EMOJI_ALIAS_TEXT, NOTES_EMOJI_GROUPS, normalizeEmojiQueryText } from "./notesEmojiData";
import unicode from "./notesEmojiUnicode.json";

type Emoji = { symbol: string; name: string; aliases: string; categories: Set<string> };
const categories = [
  ["smileys", "Smileys"], ["hands", "Gesten"], ["people", "Menschen"], ["heart", "Herzen"],
  ["work", "Arbeit"], ["tech", "Technik"], ["nature", "Natur"], ["food", "Essen"], ["travel", "Reisen"],
  ["objects", "Objekte"], ["symbols", "Symbole"], ["flags", "Flaggen"], ["activities", "Aktivitäten"],
  ["shapes", "Formen"], ["money", "Geld"], ["health", "Gesundheit"], ["time", "Zeit"],
] as const;
const unicodeGroups: Record<string, string> = {
  "Smileys & Emotion": "smileys", "People & Body": "people", "Animals & Nature": "nature", "Food & Drink": "food",
  "Travel & Places": "travel", Activities: "activities", Objects: "objects", Symbols: "symbols", Flags: "flags",
};
const relatedGroups: Record<string, string[]> = {
  heart: ["heart"], emotion: ["heart"], "body-parts": ["hands", "health"],
  "person-role": ["work"], "person-sport": ["activities"], "person-activity": ["activities"],
  "book-paper": ["work"], writing: ["work"], office: ["work"], mail: ["work", "money"], lock: ["work", "tech"],
  phone: ["tech"], computer: ["tech"], science: ["tech", "health"], tool: ["tech"], "light & video": ["tech"],
  money: ["money"], currency: ["money"], "transport-sign": ["shapes"], geometric: ["shapes"], keycap: ["shapes"],
  medical: ["health"], "face-unwell": ["health"], "person-resting": ["health"],
  time: ["time"], "sky & weather": ["time", "nature"],
};
const normalize = normalizeEmojiQueryText;
const catalog = new Map<string, Emoji>();
for (const [group, subgroup, entries] of unicode.groups as [string, string, [string, string][]][]) {
  const primary = group === "People & Body" && /^hand|^body-parts$/.test(subgroup) ? "hands" : unicodeGroups[group];
  const groups = new Set([primary, ...(relatedGroups[subgroup] ?? [])]);
  for (const [symbol, name] of entries) {
    catalog.set(symbol, { symbol, name, aliases: "", categories: new Set(groups) });
  }
}
for (const group of NOTES_EMOJI_GROUPS) {
  for (const symbol of group.emojis) {
    const entry = catalog.get(symbol) ?? { symbol, name: symbol, aliases: "", categories: new Set<string>() };
    entry.categories.add(group.id);
    catalog.set(symbol, entry);
  }
}
const categoryNames = new Map<string, string>(categories);
const groupKeywords = new Map(NOTES_EMOJI_GROUPS.map(group => [group.id as string, group.keywords]));
const index = Array.from(catalog.values(), entry => {
  const groupWords = Array.from(entry.categories, id => [categoryNames.get(id), groupKeywords.get(id)].join(" ")).join(" ");
  return { ...entry, aliases: normalize(EMOJI_ALIAS_TEXT.get(entry.symbol) ?? ""),
    normalizedName: normalize(entry.name), groupWords: normalize(groupWords) };
});
const byCategory = new Map<string, typeof index>(categories.map(([id]) => [id, index.filter(entry => entry.categories.has(id))]));
const pageSize = 96;

export default function NotesEmojiPicker({ onInsert, onClose, style, light }: {
  onInsert: (symbol: string) => void; onClose: () => void; style?: React.CSSProperties; light: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("smileys");
  const [page, setPage] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { search.current?.focus(); }, []);
  const results = useMemo(() => {
    const normalized = normalize(deferredQuery.trim());
    if (!normalized) return byCategory.get(category) ?? [];
    const tokens = normalized.split(/\s+/);
    return index.flatMap(emoji => {
      if (emoji.symbol === normalized) return [{ emoji, rank: 100 }];
      let rank = 0;
      for (const token of tokens) {
        if (emoji.normalizedName.startsWith(token)) rank += 8;
        else if (emoji.normalizedName.includes(token) || emoji.aliases.includes(token)) rank += 5;
        else if (emoji.groupWords.includes(token)) rank += 1;
        else return [];
      }
      return [{ emoji, rank }];
    }).sort((a, b) => b.rank - a.rank || Number(b.emoji.categories.has(category)) - Number(a.emoji.categories.has(category)))
      .map(item => item.emoji);
  }, [category, deferredQuery]);
  const pages = Math.ceil(results.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pages - 1));
  const pending = query !== deferredQuery;
  const pageEntries = results.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  return <section className="nx-notes-emoji-picker nx-notes-overlay" role="dialog" aria-label="Emoji auswählen"
    id="nx-notes-emoji-picker" data-light={light} style={style} onKeyDown={event => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    }}>
    <header className="nx-notes-emoji-header">
      <strong>Emojis</strong>
      <button type="button" className="nx-notes-icon-button" onClick={onClose} aria-label="Emoji-Menü schließen"><X size={17} /></button>
    </header>
    <label className="nx-notes-search-field"><Search size={16} /><input type="search" ref={search} value={query}
      aria-label="Emojis suchen" placeholder="Emoji oder Name suchen" onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
    <div className="nx-notes-emoji-categories" aria-label="Emoji-Kategorien">
      {categories.map(([id, label]) => <button key={id} type="button" aria-pressed={!query && category === id}
        onClick={() => { setCategory(id); setQuery(""); setPage(0); }}>{label}</button>)}
    </div>
    <div className="nx-notes-emoji-results" ref={grid} aria-label={query ? "Suchergebnisse" : categoryNames.get(category)} aria-busy={pending}
      onKeyDown={event => {
        const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
        if (!keys.includes(event.key)) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0 || !buttons.length) return;
        const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(" ").length;
        const offset = [-1, 1, -columns, columns][keys.indexOf(event.key)];
        event.preventDefault();
        buttons[Math.max(0, Math.min(buttons.length - 1, index + offset))].focus();
      }}>
      {pageEntries.map(({ symbol, name }, index) => <button key={symbol} type="button" title={name} aria-label={name}
        tabIndex={index === 0 ? 0 : -1} onClick={() => { if (!pending) onInsert(symbol); }}>{symbol}</button>)}
      {!pageEntries.length && <p>Keine passenden Emojis</p>}
    </div>
    <footer className="nx-notes-emoji-footer">
      <span role="status">{results.length.toLocaleString("de-DE")} Emojis</span>
      {pages > 1 && <div>
        <button type="button" className="nx-notes-icon-button" aria-label="Vorherige Emoji-Seite" disabled={currentPage === 0}
          onClick={() => { setPage(currentPage - 1); if (grid.current) grid.current.scrollTop = 0; }}><ChevronLeft size={17} /></button>
        <span>{currentPage + 1} / {pages}</span>
        <button type="button" className="nx-notes-icon-button" aria-label="Nächste Emoji-Seite" disabled={currentPage === pages - 1}
          onClick={() => { setPage(currentPage + 1); if (grid.current) grid.current.scrollTop = 0; }}><ChevronRight size={17} /></button>
      </div>}
    </footer>
  </section>;
}
