import { useEffect, useMemo, useRef, useState } from "react";
import { Clipboard, Download, FileText, Loader2, X } from "lucide-react";
import type { RepoAtlasGraph } from "../../api/repoAtlas";

type SourceFile = { path: string; content: string };
type Props = {
  graph: RepoAtlasGraph;
  repository: string;
  commit: string;
  loadFiles: (paths: string[]) => Promise<SourceFile[]>;
  onClose: () => void;
};
const MAX_FILES = 30;

function matches(path: string, patterns: string) {
  return patterns.split(/[,\n]+/).map((part) => part.trim()).filter(Boolean).some((pattern) => {
    let expression = "^";
    for (let i = 0; i < pattern.length; i++) {
      const char = pattern[i] ?? "";
      if (char === "*" && pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") { expression += "(?:.*/)?"; i += 2; }
        else { expression += ".*"; i++; }
      } else if (char === "*") expression += "[^/]*";
      else if (char === "?") expression += "[^/]";
      else expression += ".+?^$()[]{}|\\".includes(char) ? "\\" + char : char;
    }
    return new RegExp(expression + "$", "i").test(path);
  });
}

function fileTree(paths: string[]) {
  const seen = new Set<string>(), lines: string[] = [];
  for (const path of [...paths].sort()) {
    const parts = path.split("/");
    parts.forEach((part, index) => {
      const prefix = parts.slice(0, index + 1).join("/");
      if (!seen.has(prefix)) { seen.add(prefix); lines.push("  ".repeat(index) + part + (index < parts.length - 1 ? "/" : "")); }
    });
  }
  return lines.join("\n");
}

function formatContext(repository: string, commit: string, overview: string, files: SourceFile[]) {
  const tick = String.fromCharCode(96);
  const fenceFor = (content: string) => {
    const runs = content.match(new RegExp(tick + "+", "g")) ?? [];
    return tick.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  };
  return [
    "Repository: " + repository, "Commit: " + commit, "", "Architecture summary (inferred):", overview,
    "", "Selected file tree:", fileTree(files.map((file) => file.path)), "", "Source files:",
    ...files.flatMap(({ path, content }) => {
      const fence = fenceFor(content);
      return ["", "### " + path, fence, content, fence];
    }),
  ].join("\n");
}

export default function ContextExportPanel({ graph, repository, commit, loadFiles, onClose }: Props) {
  const available = useMemo(() => [...new Set(graph.contextFiles ?? graph.nodes.flatMap((node) => node.filePaths))].sort(), [graph]);
  const [selected, setSelected] = useState<Set<string>>(() => {
    const preferred = [...(graph.diagram?.nodes.filter((node) => node.entryPoint) ?? []), ...(graph.diagram?.nodes ?? [])].map((node) => node.path);
    return new Set([...new Set(preferred)].filter((path) => available.includes(path)).slice(0, 8));
  });
  const [include, setInclude] = useState("");
  const [exclude, setExclude] = useState("");
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const preview = useRef<HTMLTextAreaElement>(null);
  const filtered = available.filter((path) => (!include.trim() || matches(path, include)) && (!exclude.trim() || !matches(path, exclude)));

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const keydown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); previous?.focus(); };
  }, [onClose]);

  const updateSelection = (next: Set<string>) => { setSelected(next); setText(""); setNotice(""); };
  const toggle = (path: string) => {
    const next = new Set(selected);
    if (next.has(path)) next.delete(path);
    else if (next.size < MAX_FILES) next.add(path);
    else { setNotice("Choose up to 30 files per export."); return; }
    updateSelection(next);
  };
  const generate = async () => {
    if (!selected.size) return;
    setBusy(true); setNotice(""); setText("");
    try {
      const paths = [...selected].sort();
      const files = await loadFiles(paths);
      if (!files.length) throw new Error("No selected files could be read within the export limits.");
      const found = new Set(files.map((file) => file.path));
      const skipped = paths.filter((path) => !found.has(path));
      setText(formatContext(repository, commit, graph.overview, files));
      setNotice(skipped.length ? "Some files were unavailable or exceeded the size limit: " + skipped.join(", ") : "Text is ready to copy.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not prepare the export."); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setNotice("Copied to clipboard."); }
    catch { preview.current?.focus(); preview.current?.select(); setNotice("Text selected. Press Ctrl+C or Cmd+C to copy."); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = repository.replace(/[^a-z0-9_-]+/gi, "-") + "-context.txt";
    link.click(); URL.revokeObjectURL(url);
  };

  return <div className="atlas-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="atlas-export-panel" role="dialog" aria-modal="true" aria-labelledby="atlas-export-title">
      <header className="atlas-export-header">
        <div><span className="atlas-export-kicker">Repository tools</span><h2 id="atlas-export-title">Code context export</h2>
          <p>Choose source files and prepare one text package.</p></div>
        <button ref={closeButton} className="atlas-export-close" onClick={onClose} aria-label="Close export"><X size={18}/></button>
      </header>
      <div className="atlas-export-columns">
        <div className="atlas-export-picker">
          <div className="atlas-export-filters">
            <label>Include patterns<input value={include} onChange={(e) => setInclude(e.target.value)} placeholder="src/**, **/*.tsx"/></label>
            <label>Exclude patterns<input value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder="**/*.test.ts, docs/**"/></label>
          </div>
          <div className="atlas-export-list-heading"><strong>{selected.size} / {MAX_FILES} selected</strong>
            <button disabled={busy || !filtered.length} onClick={() => updateSelection(new Set(filtered.slice(0, MAX_FILES)))}>
              {filtered.length > MAX_FILES ? "Select first 30" : "Select filtered"}
            </button>
            <button disabled={busy || !selected.size} onClick={() => updateSelection(new Set())}>Clear</button></div>
          <div className="atlas-export-files">
            {filtered.map((path) => <label key={path}><input type="checkbox" checked={selected.has(path)}
              disabled={busy || (!selected.has(path) && selected.size >= MAX_FILES)} onChange={() => toggle(path)}/><code>{path}</code></label>)}
            {!filtered.length && <p>No indexed files match these patterns.</p>}
          </div>
          <p className="atlas-export-hint">Up to 30 files, 32 KB each, 512 KB total. Refresh the map to update the file index.</p>
        </div>
        <div className="atlas-export-result">
          <div className="atlas-export-list-heading"><strong><FileText size={16}/> Text preview</strong></div>
          {text ? <textarea ref={preview} readOnly value={text} aria-label="Generated context text"/> :
            <div className="atlas-export-placeholder">
              <FileText size={22}/><strong>Selected files</strong>
              {selected.size ? <ul>{[...selected].sort().map((path) => <li key={path}>{path}</li>)}</ul> : <span>Select files from the list.</span>}
            </div>}
        </div>
      </div>
      <footer className="atlas-export-footer">
        <div role="status">{notice}</div>
        <div><button className="atlas-action" disabled={!text || busy} onClick={() => void copy()}><Clipboard size={15}/> Copy text</button>
          <button className="atlas-action" disabled={!text || busy} onClick={download}><Download size={15}/> Download</button>
          <button className="atlas-action atlas-primary" disabled={!selected.size || busy} onClick={() => void generate()}>
            {busy ? <Loader2 size={15} className="animate-spin"/> : <FileText size={15}/>} Generate text</button></div>
      </footer>
    </section>
  </div>;
}
