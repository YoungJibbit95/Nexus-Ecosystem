import { InlineViewTools } from "../app/InlineViewTools";
import React, { useMemo, useState } from "react";
import { Copy, Download, FileCode2, LockKeyhole, Search } from "lucide-react";
import { useApp } from "../store/appStore";
import { useTheme } from "../store/themeStore";
import { buildCodeArchive, codeDownloadName, downloadCodeArchiveFile } from "./codeArchive";
import "./ToolsWorkspace.css";

/** Compatibility route for files saved before code editing moved to Nexus Code. */
export function CodeView() {
  const codes = useApp((state) => state.codes);
  const folders = useApp((state) => state.folders);
  const activeCodeId = useApp((state) => state.activeCodeId);
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const files = useMemo(() => Array.isArray(codes) ? codes : [], [codes]);
  const visibleFiles = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return files.filter((file) => String(file.name || "").toLocaleLowerCase().includes(search));
  }, [files, query]);
  const download = (name: string, content: string, type = "application/octet-stream") => {
    try {
      downloadCodeArchiveFile(name, content, type);
      setStatus("Download angefordert: " + name);
    } catch {
      setStatus("Download nicht möglich. Bitte erneut versuchen oder das Daten-Backup in Settings verwenden.");
    }
  };

  const [picked, setPicked] = useState(activeCodeId);
  const selected = visibleFiles.find(file => file.id === picked) ?? visibleFiles[0];
  const content = String(selected?.content ?? "");
  const lineCount = useMemo(() => content ? content.split(/\r\n?|\n/).length : 0, [content]);
  const numbers = useMemo(() => lineCount <= 20000
    ? Array.from({ length: lineCount }, (_, i) => i + 1).join("\n")
    : null, [lineCount]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setStatus("Quelltext kopiert.");
    } catch {
      setStatus("Kopieren fehlgeschlagen. Markiere den Quelltext und kopiere ihn manuell.");
    }
  };

  return (
    <section className="nx-tools-page" data-theme={theme.mode} aria-labelledby="code-archive-title">
      <header className="nt-row nt-heading">
        <div>
          <h1 id="code-archive-title">Code-Archiv</h1>
          <p>Gespeicherte Dateien lesen und exportieren</p>
        </div>
        <button type="button" className="nt-action nt-primary" disabled={!files.length}
          onClick={() => download("nexus-code-archive.json", buildCodeArchive(files, folders), "application/json")}>
          <Download size={16}/> Gesamtes Archiv (.json)
        </button>
        <InlineViewTools />
      </header>
      <div className="nt-grid nt-archive">
        <section className="nt-card">
          <div className="nt-row"><h2>Dateien</h2><span className="nt-tag">{visibleFiles.length}</span></div>
          <label className="nt-search">
            <Search size={16}/>
            <input type="search" aria-label="Archivdateien durchsuchen" value={query} onChange={(event) => {
              setQuery(event.target.value);
              setStatus("");
            }} placeholder="Dateien durchsuchen" />
          </label>
          <div className="nt-scroll custom-scrollbar">
            {visibleFiles.map(file => (
              <button type="button" className="nt-item" key={file.id} aria-pressed={file.id === selected.id}
                onClick={() => { setPicked(file.id); setStatus(""); }}>
                <FileCode2 size={18}/><span>{file.name || "Unbenannte Datei"}<small>{file.lang || "Text"}</small></span>
              </button>
            ))}
            {!visibleFiles.length && <p>{files.length ? "Keine Treffer." : "Keine Dateien vorhanden."}</p>}
          </div>
          <p className="nt-note">Code bearbeiten und ausführen kannst du in Nexus Code.</p>
        </section>
        <section className="nt-card nt-dark nt-reader">
          {selected ? (
            <>
              <div className="nt-row nt-bar">
                <strong>{selected.name || "Unbenannte Datei"}</strong>
                <span className="nt-tag"><LockKeyhole size={13}/> Nur lesen</span>
                <div className="nt-actions">
                  <button className="nt-action" type="button" onClick={copy} disabled={!content}><Copy size={15}/> Kopieren</button>
                  <button type="button" className="nt-action" aria-label={(selected.name || "Datei") + " herunterladen"}
                    onClick={() => download(codeDownloadName(selected.name), content)}>
                    <Download size={15}/> Datei exportieren
                  </button>
                </div>
              </div>
              <pre tabIndex={0} className="nt-scroll custom-scrollbar" aria-label={(selected.name || "Datei") + " Quelltext"}>
                {numbers && <span aria-hidden="true">{numbers}</span>}<code>{content || "(Leere Datei)"}</code>
              </pre>
              <div className="nt-row nt-bar">
                <small>{selected.lang || "Text"} · {lineCount} {lineCount === 1 ? "Zeile" : "Zeilen"}</small>
                <span role="status">{status}</span>
              </div>
            </>
          ) : <p className="nt-blank">{files.length ? "Keine Datei entspricht deiner Suche." : "Keine alten Code-Dateien vorhanden. Neue Projekte startest du in Nexus Code."}</p>}
        </section>
      </div>
    </section>
  );
}
