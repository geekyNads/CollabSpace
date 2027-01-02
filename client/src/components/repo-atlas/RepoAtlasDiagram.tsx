import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Expand, ExternalLink, Minus, Plus, Search, Scan, X } from "lucide-react";
import type { RepoAtlasDiagram as DiagramData } from "../../api/repoAtlas";
import { buildDiagramLayout, FILE_HEIGHT, FILE_WIDTH, type DiagramLayout } from "./diagram-layout";
import { mappedFilePages } from "./mapped-file-pages";
import { getNodeRoleStyle } from "./node-role-style";
import { getEdgeKindText, withEdgeKind } from "./edge-kind";
import { searchDiagramFiles, changeDiagramZoom, nextNavigationIndex } from "./diagram-navigation";
import "./repo-atlas-diagram.css";

export default function RepoAtlasDiagram({
  diagram,
  sourceUrl,
  onLayoutChange,
}: {
  diagram: DiagramData;
  sourceUrl: (path: string) => string;
  onLayoutChange?: (layout: DiagramLayout) => void;
}) {
  const viewer = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const focusFile = useRef("");
  const markerId = "atlas-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [width, setWidth] = useState(1000);
  const [expanded, setExpanded] = useState(false);
  const [allFiles, setAllFiles] = useState(false);
  const [allLinks, setAllLinks] = useState(false);
  const [selected, setSelected] = useState("");
  const [hovered, setHovered] = useState("");
  const [pinned, setPinned] = useState("");
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(0);
  const [linkPage, setLinkPage] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeResult, setActiveResult] = useState(0);
  const [depth, setDepth] = useState(1);
  const [selectedEdge, setSelectedEdge] = useState("");
  const pageSize = 32, linkSize = 250;
  const fileIndex = useMemo(() => new Map(diagram.nodes.map((file) => [file.id, file])), [diagram.nodes]);
  const orderedFiles = useMemo(() => [...diagram.nodes].sort((a, b) => a.path.localeCompare(b.path)), [diagram.nodes]);
  const filePages = useMemo(() => mappedFilePages(diagram, pageSize), [diagram]);
  const filePageIndex = useMemo(() => new Map(filePages.flatMap((files, index) => files.map((file) => [file.id, index] as const))), [filePages]);
  const pageCount = Math.max(1, filePages.length);
  const currentPage = Math.min(page, pageCount - 1);
  const scopedDiagram = useMemo(() => {
    const nodes = allFiles ? filePages[currentPage] ?? [] : orderedFiles;
    const ids = new Set(nodes.map((file) => file.id));
    return { ...diagram, nodes, edges: diagram.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)) };
  }, [diagram, allFiles, filePages, orderedFiles, currentPage]);
  const linkPageCount = Math.max(1, Math.ceil(scopedDiagram.edges.length / linkSize));
  const currentLinkPage = Math.min(linkPage, linkPageCount - 1);
  const canvasDiagram = useMemo(() => allLinks && allFiles
    ? { ...scopedDiagram, edges: scopedDiagram.edges.slice(currentLinkPage * linkSize, (currentLinkPage + 1) * linkSize) }
    : scopedDiagram, [scopedDiagram, allLinks, allFiles, currentLinkPage]);
  const columns = width < 570 ? 1 : width < 950 ? 2 : 3;
  const layout = useMemo(() => buildDiagramLayout(canvasDiagram, columns, allFiles, allLinks), [canvasDiagram, columns, allFiles, allLinks]);
  const fit = Math.min(1, Math.max(0.62, (width - 24) / layout.width));
  const scale = fit * zoom;
  const active = pinned || hovered || selected;
  const selectedFile = fileIndex.get(selected);
  const edgeInfo = diagram.edges.find((edge) => edge.id === selectedEdge);
  const outgoing = diagram.edges.filter((edge) => edge.source === selected).flatMap((edge) => {
    const file = fileIndex.get(edge.target);
    return file ? [{ file, relation: withEdgeKind(edge.label, edge.kind) }] : [];
  });
  const incoming = diagram.edges.filter((edge) => edge.target === selected).flatMap((edge) => {
    const file = fileIndex.get(edge.source);
    return file ? [{ file, relation: withEdgeKind(edge.label, edge.kind) }] : [];
  });
  const highlights = useMemo(() => {
    const ids = new Set<string>(active ? [active] : []), edges = new Set<string>();
    if (!active) return { ids, edges };
    const limit = hovered && !pinned ? 1 : depth === 0 ? Infinity : depth;
    let frontier = new Set([active]);
    for (let level = 0; frontier.size && level < limit; level++) {
      const next = new Set<string>();
      for (const edge of diagram.edges) {
        if (frontier.has(edge.source) || frontier.has(edge.target)) {
          edges.add(edge.id);
          for (const id of [edge.source, edge.target]) if (!ids.has(id)) { ids.add(id); next.add(id); }
        }
      }
      frontier = next;
    }
    return { ids, edges };
  }, [active, hovered, pinned, depth, diagram.edges]);

  useLayoutEffect(() => {
    const element = viewer.current;
    if (!element) return;
    const update = () => setWidth(Math.round(element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);
  useLayoutEffect(() => {
    if (!focusFile.current || !viewport.current) return;
    const file = layout.files.find((item) => item.file.id === focusFile.current);
    if (!file) return;
    const pane = viewport.current;
    pane.scrollTo({
      left: Math.max(0, (file.x + FILE_WIDTH / 2) * scale - pane.clientWidth / 2),
      top: Math.max(0, (file.y + FILE_HEIGHT / 2) * scale - pane.clientHeight / 2),
    });
    focusFile.current = "";
  }, [layout, scale, selected]);

  const resetView = () => { setZoom(1); setHovered(""); viewport.current?.scrollTo({ left: 0, top: 0 }); };
  const changeFiles = (value: boolean) => {
    setAllFiles(value); setSelected(""); setSelectedEdge(""); setPinned(""); setPage(0); setLinkPage(0);
    if (!value) setAllLinks(false);
    resetView();
  };
  const inspect = (id: string) => {
    focusFile.current = id;
    if (!layout.files.some((item) => item.file.id === id)) {
      setAllFiles(true);
      setPage(filePageIndex.get(id) ?? 0);
      setAllLinks(false); setLinkPage(0);
    }
    setHovered("");
    setSelected(id); setSelectedEdge(""); setSearch(""); setSearchOpen(false);
  };
  const results = searchDiagramFiles(orderedFiles, search).slice(0, 10);
  const isRelatedWire = (id: string) => highlights.edges.has(id) || selectedEdge === id;
  const wires = [...layout.wires].sort((a, b) => Number(isRelatedWire(a.id)) - Number(isRelatedWire(b.id)));

  return <section ref={viewer} className={"atlas-viewer" + (expanded ? " atlas-fullscreen" : "")} aria-label="Repository architecture diagram">
    <div className="atlas-diagram-toolbar">
      <div className="atlas-diagram-title"><strong>Architecture</strong><span>File connections</span></div>
      <div className="atlas-diagram-controls">
        <div className="atlas-search-control">
          <button className="atlas-link-toggle" aria-label="Search architecture" aria-expanded={searchOpen}
            onClick={() => { setSearchOpen(!searchOpen); setSearch(""); }}><Search size={15}/></button>
          {searchOpen && <div className="atlas-search-popover">
            <input autoFocus value={search} onChange={(event) => { setSearch(event.target.value); setActiveResult(0); }} onKeyDown={(event) => {
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && results.length) {
                event.preventDefault();
                setActiveResult((index) => nextNavigationIndex(index, results.length, event.key));
              } else if (event.key === "Enter" && results.length) {
                event.preventDefault();
                inspect(results[activeResult]?.id ?? results[0].id);
                viewport.current?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setSearch("");
                setSearchOpen(false);
                viewport.current?.focus();
              }
            }} placeholder="Find a file" aria-label="Find a file"/>
            {search.trim() && <div>{results.length ? results.map((file, index) => <button key={file.id}
                aria-current={index === activeResult ? "true" : undefined}
                style={index === activeResult ? { outline: "2px solid currentColor", outlineOffset: "-2px" } : undefined} onClick={() => inspect(file.id)}>
              <strong>{file.title}</strong><code>{file.path}</code>
            </button>) : <p>No matching files.</p>}</div>}
          </div>}
        </div>
        <div className="atlas-toolset" aria-label="Diagram view">
          <button className={!allFiles ? "atlas-tool-active" : ""} aria-pressed={!allFiles} onClick={() => changeFiles(false)}>Overview</button>
          <button className={allFiles ? "atlas-tool-active" : ""} aria-pressed={allFiles} onClick={() => changeFiles(true)}>Mapped files</button>
        </div>
        <button className={"atlas-link-toggle" + (allLinks ? " atlas-tool-active" : "")} aria-pressed={allLinks} onClick={() => {
          setAllLinks(!allLinks); setLinkPage(0); resetView();
        }}>All links</button>
        <div className="atlas-toolset">
          <button aria-label="Zoom out" disabled={zoom <= 0.7} onClick={() => setZoom((value) => changeDiagramZoom(value, -1))}><Minus size={15}/></button>
          <output aria-label="Zoom level">{Math.round(scale * 100)}%</output>
          <button aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom((value) => changeDiagramZoom(value, 1))}><Plus size={15}/></button>
        </div>
        <div className="atlas-toolset">
          <button onClick={resetView} title="Fit diagram to width"><Scan size={15}/>Fit</button>
          <button aria-label={expanded ? "Exit full screen" : "Expand diagram"} onClick={() => setExpanded(!expanded)}>{expanded ? <X size={16}/> : <Expand size={16}/>}</button>
        </div>
      </div>
    </div>
    {edgeInfo && <div className="atlas-edge-detail">
      <button onClick={() => inspect(edgeInfo.source)}>{fileIndex.get(edgeInfo.source)?.title ?? edgeInfo.source}</button>
      <span>→ {withEdgeKind(edgeInfo.label, edgeInfo.kind)} →</span>
      <button onClick={() => inspect(edgeInfo.target)}>{fileIndex.get(edgeInfo.target)?.title ?? edgeInfo.target}</button>
      {edgeInfo.evidence?.contract && <span>{edgeInfo.evidence.contract.method} {edgeInfo.evidence.contract.path}</span>}
      {edgeInfo.evidence && <a href={sourceUrl(edgeInfo.evidence.file) + (edgeInfo.evidence.usage?.line || edgeInfo.evidence.line ? "#L" + (edgeInfo.evidence.usage?.line ?? edgeInfo.evidence.line) : "")}
        target="_blank" rel="noreferrer">{edgeInfo.evidence.usage || edgeInfo.evidence.contract ? "Source usage" : edgeInfo.evidence.kind}{edgeInfo.evidence.usage?.line || edgeInfo.evidence.line ? " · line " + (edgeInfo.evidence.usage?.line ?? edgeInfo.evidence.line) : ""} <ExternalLink size={12}/></a>}
      {edgeInfo.evidence?.contract?.targetLine && <a href={sourceUrl(edgeInfo.target) + "#L" + edgeInfo.evidence.contract.targetLine}
        target="_blank" rel="noreferrer">Route · line {edgeInfo.evidence.contract.targetLine} <ExternalLink size={12}/></a>}
      <button onClick={() => setSelectedEdge("")} aria-label="Close connection details"><X size={14}/></button>
    </div>}
    {selectedFile && <div className="atlas-file-details">
      <div className="atlas-detail-heading">
        <div><strong>{selectedFile.title}</strong><code>{selectedFile.path}</code></div>
        <label className="atlas-depth-control">Connections
          <select value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
            <option value={1}>Direct</option><option value={2}>2 levels</option><option value={3}>3 levels</option><option value={0}>All levels</option>
          </select>
        </label>
        <a href={sourceUrl(selectedFile.path)} target="_blank" rel="noreferrer">Open file <ExternalLink size={14}/></a>
        <button onClick={() => setSelected("")} aria-label="Close file details"><X size={16}/></button>
      </div>
      <p className="atlas-file-meta">{[selectedFile.language, selectedFile.role,
        selectedFile.metrics ? selectedFile.metrics.incoming + " in · " + selectedFile.metrics.outgoing + " out" : ""].filter(Boolean).join(" · ")}
        {selectedFile.classification && " · " + selectedFile.classification.confidence + " classification confidence"}</p>
      <div className="atlas-detail-links">
        {[{ label: "References", files: outgoing }, { label: "Referenced by", files: incoming }].map((section) => <details key={section.label}>
          <summary>{section.label} <span>{section.files.length}</span></summary>
          {section.files.length ? <div className="atlas-detail-list">{section.files.map(({ file, relation }) => <button key={file.id} onClick={() => inspect(file.id)}>{file.title}<small>{relation}</small><ArrowRight size={12}/></button>)}</div> : <p>No mapped links.</p>}
        </details>)}
      </div>
    </div>}
    <div ref={viewport} className="atlas-diagram-viewport" tabIndex={0} aria-label="Scrollable architecture diagram">
      {!layout.wires.length && <div className="atlas-no-links">
        No connections are available in this view.
        {!allLinks && diagram.edges.length > 0 && <button onClick={() => { setAllLinks(true); setAllFiles(true); setPage(0); }}>Show source links</button>}
      </div>}
      <div className="atlas-stage-size" style={{ width: layout.width * scale, height: layout.height * scale }}>
        <div className="atlas-stage" style={{ width: layout.width, height: layout.height, transform: "scale(" + scale + ")" }}>
          {layout.clusters.map((cluster) => <div key={cluster.id} aria-hidden="true" className={"atlas-cluster atlas-tone-" + cluster.tone}
            style={{ left: cluster.x, top: cluster.y, width: cluster.width, height: cluster.height }}>
            <span>{cluster.label}</span>
          </div>)}
          <svg className="atlas-wires" width={layout.width} height={layout.height} aria-hidden="true">
            <defs>
              <marker id={markerId + "-normal"} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse"><path className="atlas-arrow" d="M 0 0 L 10 5 L 0 10 z"/></marker>
              <marker id={markerId + "-active"} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path className="atlas-arrow-active" d="M 0 0 L 10 5 L 0 10 z"/></marker>
            </defs>
            {wires.map((wire) => {
              const lit = isRelatedWire(wire.id);
              return <g key={wire.id}>
                <title>{wire.source + " " + withEdgeKind(wire.label, wire.kind) + " " + wire.target}</title>
                <path className="atlas-wire-hit" d={wire.path} fill="none" stroke="transparent" strokeWidth={12} onClick={() => { setSelectedEdge(wire.id); setSelected(""); }}/>
                <path className="atlas-wire-cut" d={wire.path}/>
                <path className={"atlas-wire-line" + (getEdgeKindText(wire.kind) ? " atlas-wire-dashed" : "") + (lit ? " atlas-wire-active" : active ? " atlas-wire-muted" : "")} d={wire.path} markerEnd={"url(#" + markerId + (lit ? "-active)" : "-normal)")}/>
              </g>;
            })}
            {wires.filter((wire) => wire.labelX >= 0).map((wire) => {
              const lit = isRelatedWire(wire.id);
              const labelWidth = Math.max(42, wire.label.length * 6 + 12);
              return <g key={"label-" + wire.id} className={"atlas-wire-caption" + (lit ? " atlas-caption-active" : active ? " atlas-caption-muted" : "")}>
                <rect x={wire.labelX - labelWidth / 2} y={wire.labelY - 8} width={labelWidth} height={16} rx={5}/>
                <text x={wire.labelX} y={wire.labelY} dominantBaseline="central" textAnchor="middle">{wire.label}</text>
              </g>;
            })}
          </svg>
          {layout.files.map(({ file, x, y, tone }) => {
            const roleStyle = getNodeRoleStyle(file.entryPoint ? file.role ?? "entry" : file.role);
            return <div key={file.id} className={"atlas-node-wrap atlas-tone-" + tone + (roleStyle ? " " + roleStyle.className : "") + (active === file.id ? " atlas-node-active" : "") + (active && !highlights.ids.has(file.id) ? " atlas-node-muted" : "")}
              style={{ left: x, top: y, width: FILE_WIDTH, height: FILE_HEIGHT }}
              onMouseEnter={() => setHovered(file.id)} onMouseLeave={() => setHovered("")}
              onFocusCapture={() => setHovered(file.id)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setHovered(""); }}>
              <button className={"atlas-node" + (file.entryPoint ? " atlas-node-entry" : "")} aria-pressed={selected === file.id}
    onKeyDown={(event) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;

      const nodes = Array.from(
        viewport.current?.querySelectorAll<HTMLButtonElement>("button.atlas-node") ?? []
      );

      const current = nodes.indexOf(event.currentTarget);
      if (current < 0) return;

      event.preventDefault();
      nodes[nextNavigationIndex(current, nodes.length, event.key)]?.focus();
    }}
                onClick={() => setSelected((current) => current === file.id ? "" : file.id)}>
                <strong>{file.title}</strong>
                <span className="atlas-node-meta"><span>{file.path.split("/").at(-1)}</span>{roleStyle && <span className="atlas-node-role">{roleStyle.label}</span>}</span>
              </button>
              <label className="atlas-node-pin" title="Keep connections highlighted">
                <input type="checkbox" checked={pinned === file.id} aria-label={"Keep " + file.title + " highlighted"}
                  onChange={(event) => setPinned(event.target.checked ? file.id : "")}/>
              </label>
              <a className="atlas-node-source" href={sourceUrl(file.path)} target="_blank" rel="noreferrer" aria-label={"Open " + file.path + " on GitHub"} title={file.path}><ExternalLink size={13}/></a>
            </div>;
          })}
        </div>
      </div>
    </div>
    {allFiles && <div className="atlas-pagination">
      <span>Files {orderedFiles.length ? currentPage * pageSize + 1 : 0}–{Math.min((currentPage + 1) * pageSize, orderedFiles.length)} of {orderedFiles.length}</span>
      <button disabled={currentPage === 0} onClick={() => { setPage(currentPage - 1); setLinkPage(0); resetView(); }} aria-label="Previous file page"><ChevronLeft size={15}/></button>
      <button disabled={currentPage + 1 >= pageCount} onClick={() => { setPage(currentPage + 1); setLinkPage(0); resetView(); }} aria-label="Next file page"><ChevronRight size={15}/></button>
      {allLinks && <><span>Links {currentLinkPage + 1} / {linkPageCount}</span>
        <button disabled={!currentLinkPage} onClick={() => { setLinkPage(currentLinkPage - 1); resetView(); }} aria-label="Previous link page"><ChevronLeft size={15}/></button>
        <button disabled={currentLinkPage + 1 >= linkPageCount} onClick={() => { setLinkPage(currentLinkPage + 1); resetView(); }} aria-label="Next link page"><ChevronRight size={15}/></button></>}
    </div>}
    <div className="atlas-diagram-footer"><span className="atlas-legend-arrow">→</span> {allLinks ? "All source links" : "Key connections"} <span className="atlas-footer-divider">·</span> Tick a file to keep its connections highlighted
      {diagram.edges.some((edge) => edge.kind) && <>
        <span className="atlas-line-key"><svg width="24" height="4" aria-hidden="true"><path className="atlas-wire-line" d="M0 2H24"/></svg>Solid: direct</span>
        <span className="atlas-line-key"><svg width="24" height="4" aria-hidden="true"><path className="atlas-wire-line atlas-wire-dashed" d="M0 2H24"/></svg>Dashed: indirect, async or type-only</span>
      </>}
    </div>
  </section>;
}
