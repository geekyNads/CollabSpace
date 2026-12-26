import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Code2, Copy, Download, ExternalLink, FileDown, Info, Loader2, RefreshCw, X } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { exportRepositoryContext, generatePublicRepoAtlas, generateRepoAtlas, getPublicRepoAtlas, getRepoAtlas, type RepoAtlasGraph, type RepoAtlasResponse } from "../api/repoAtlas";
import { ApiError } from "../lib/api";
import RepoAtlasDiagramView from "../components/repo-atlas/RepoAtlasDiagram";
import ContextExportPanel from "../components/repo-atlas/ContextExportPanel";

const active = (status?: string | null) => status === "QUEUED" || status === "RUNNING";

function mermaidSource(graph: RepoAtlasGraph) {
  const diagram = graph.diagram;
  if (!diagram) return "flowchart TD";
  const ids = new Map(diagram.nodes.map((node, index) => [node.id, "n" + index]));
  const clean = (value: string) => [...value].map((character) => '"[]<>\r\n'.includes(character) ? " " : character).join("");
  return ["flowchart TD", ...diagram.nodes.map((node) => '  ' + ids.get(node.id) + '["' + clean(node.title) + '<br/>' + clean(node.path) + '"]'),
    ...diagram.edges.map((edge) => "  " + ids.get(edge.source) + " -->|" + clean(edge.label) + "| " + ids.get(edge.target))].join("\n");
}

function downloadText(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function RepoAtlasPage() {
  const { currentWorkspace } = useWorkspace();
  const { repositoryId = "", owner = "", name = "", repo = "", branch = "" } = useParams();
  const repoParam = name || repo;
  const isPublic = Boolean(owner && repoParam);
  const workspaceId = currentWorkspace?.id ?? "";
  const queryClient = useQueryClient();
  const [exportOpen, setExportOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const closeContext = useCallback(() => setContextOpen(false), []);
  const [message, setMessage] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const handledRateErrors = useRef(new WeakSet<Error>());
  const queryKey = useMemo(() => isPublic ? ["repo-atlas-public", owner, repoParam, branch || "default"] : ["repo-atlas", workspaceId, repositoryId], [isPublic, owner, repoParam, branch, workspaceId, repositoryId]);
  const query = useQuery({
    queryKey,
    queryFn: () => isPublic ? getPublicRepoAtlas(owner, repoParam, branch || undefined) : getRepoAtlas(workspaceId, repositoryId),
    enabled: isPublic || Boolean(workspaceId && repositoryId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 429) && count < 2,
    refetchOnReconnect: false,
    refetchInterval: (q) => q.state.error instanceof ApiError && q.state.error.status === 429
      ? false : active(q.state.data?.job?.status) ? 10_000 : false,
  });
  const generate = useMutation({
    mutationFn: () => isPublic ? generatePublicRepoAtlas(owner, repoParam, branch || undefined) : generateRepoAtlas(workspaceId, repositoryId),
    onSuccess: ({ job }) => {
      queryClient.setQueryData<RepoAtlasResponse>(queryKey, (previous) => previous ? { ...previous, job } : previous);
    },
  });
  const response = query.data;
  const snapshot = response?.snapshot;
  const graph = snapshot?.graph;
  const job = response?.job;
  useEffect(() => {
    const errors = [query.error, generate.error].filter((error): error is ApiError => error instanceof ApiError && error.status === 429 && !handledRateErrors.current.has(error));
    if (!errors.length) return;
    errors.forEach((error) => handledRateErrors.current.add(error));
    const delay = Math.max(...errors.map((error) => error.retryAfterMs ?? (/map limit reached/i.test(error.message) ? 3_600_000 : 60_000)));
    setNow(Date.now());
    setCooldownUntil((previous) => Math.max(previous, Date.now() + delay));
  }, [query.error, generate.error]);
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);
  const waitSeconds = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  const sourceUrl = useCallback((path: string) => {
    if (!snapshot || path.startsWith("/") || path.split("/").includes("..") || path.includes("\\")) return "";
    return "https://github.com/" + encodeURIComponent(snapshot.owner_login) + "/" + encodeURIComponent(snapshot.repository_name) + "/blob/" + encodeURIComponent(snapshot.commit_sha) + "/" + path.split("/").map(encodeURIComponent).join("/");
  }, [snapshot]);
  const diagram = graph?.diagram ?? null;

  const copyMermaid = async () => {
    if (!graph) return;
    try { await navigator.clipboard.writeText(mermaidSource(graph)); setMessage("Mermaid diagram copied."); }
    catch { setMessage("Clipboard unavailable. Use Download Mermaid instead."); }
    setExportOpen(false);
  };
  const editMermaid = () => {
    if (!graph) return;
    const state = JSON.stringify({ code: mermaidSource(graph), mermaid: { theme: "default" }, autoSync: true, updateDiagram: true });
    const encoded = btoa(Array.from(new TextEncoder().encode(state), (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    window.open("https://mermaid.live/edit#base64:" + encoded, "_blank", "noopener,noreferrer");
  };
  const loadContextFiles = async (paths: string[]): Promise<Array<{ path: string; content: string }>> => {
    if (!snapshot) throw new Error("Generate a map first.");
    if (!isPublic) return (await exportRepositoryContext(workspaceId, repositoryId, paths)).files;
    const files: Array<{ path: string; content: string }> = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, paths.length) }, async () => {
      while (next < paths.length) {
        const path = paths[next++];
        if (!path) continue;
        const url = "https://raw.githubusercontent.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repoParam) + "/" + encodeURIComponent(snapshot.commit_sha) + "/" + path.split("/").map(encodeURIComponent).join("/");
        const result = await fetch(url);
        if (!result.ok) continue;
        const bytes = new Uint8Array(await result.arrayBuffer());
        if (bytes.byteLength <= 32_000 && !bytes.includes(0)) files.push({ path, content: new TextDecoder().decode(bytes) });
      }
    }));
    if (files.reduce((total, file) => total + new TextEncoder().encode(file.content).byteLength, 0) > 512_000) {
      throw new Error("Context export is limited to 512 KB. Remove some files and try again.");
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  };

  if (query.isLoading) return <div className="py-16 text-center text-sm text-slate-500">Loading architecture map…</div>;
  if (!response) return <div role="alert" className="atlas-notice">
    <p>{query.error instanceof Error ? query.error.message : "Architecture map could not be loaded."}</p>
    <button className="atlas-action mt-3" disabled={waitSeconds > 0} onClick={() => void query.refetch()}>
      {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Retry loading"}
    </button>
  </div>;
  const [repoOwner, ...repoParts] = response.repository.fullName.split("/");
  const repoName = repoParts.join("/");
  const repoQuery = isPublic ? "" : "?repository=" + encodeURIComponent(repositoryId);
  return <div className="atlas-page">
    <header className="atlas-page-header">
      <div className="min-w-0"><Link to={isPublic ? "/" : "/repositories"} className="atlas-back"><ArrowLeft size={13}/>{isPublic ? "Architecture home" : "Repositories"}</Link>
        <h1><span>{repoOwner} / </span>{repoName}{branch ? <span> ({branch})</span> : null}</h1></div>
      <div className="atlas-page-actions">
        <a className="atlas-action" href="#repository-overview"><Info size={16}/>Info</a>
        <button className="atlas-action" disabled={!graph || !snapshot} onClick={() => setContextOpen(true)}><FileDown size={16}/>Context</button>
        <div className="relative"><button className="atlas-action" onClick={() => setExportOpen((value) => !value)} aria-expanded={exportOpen}><Download size={16}/>Export<ChevronDown size={14}/></button>
          {exportOpen && <div className="atlas-menu">
            <button onClick={() => { if (graph) downloadText(mermaidSource(graph), repoName + "-architecture.mmd", "text/plain"); setExportOpen(false); }}><Download size={15}/>Download Mermaid</button>
            <button onClick={() => void copyMermaid()}><Copy size={15}/>Copy Mermaid</button>
          </div>}
        </div>
        <button className="atlas-action" onClick={editMermaid} disabled={!graph?.diagram}><Code2 size={16}/>Edit in Mermaid<ExternalLink size={13}/></button>
        {snapshot && <button className="atlas-action atlas-primary" onClick={() => generate.mutate()} disabled={generate.isPending || active(job?.status) || waitSeconds > 0}>{generate.isPending || active(job?.status) ? <Loader2 size={16} className="animate-spin"/> : <RefreshCw size={16}/>} {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Regenerate"}</button>}
      </div>
    </header>
    {generate.error instanceof Error && <p role="alert" className="atlas-notice">{generate.error.message}</p>}
    {query.isError && <div role="alert" className="atlas-notice">{query.error instanceof Error ? query.error.message : "Map updates could not be loaded."} <button className="underline" disabled={waitSeconds > 0} onClick={() => void query.refetch()}>{waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Retry updates"}</button></div>}
    {job?.status === "FAILED" && <p role="alert" className="atlas-notice">Map generation failed. {job.error_message || "Try again when the RepoAtlas worker is running."}</p>}
    {message && <div role="status" className="atlas-notice flex items-center justify-between gap-3">{message}<button onClick={() => setMessage("")} aria-label="Dismiss message"><X size={15}/></button></div>}
    {graph && graph.schemaVersion < 6 && <div className="atlas-notice flex flex-wrap items-center justify-between gap-3">
      <span>This map uses an older snapshot. Regenerate it for detailed connection labels.</span>
      <button className="atlas-action" disabled={generate.isPending || active(job?.status) || waitSeconds > 0} onClick={() => generate.mutate()}>
        <RefreshCw size={15}/> {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Regenerate map"}
      </button>
    </div>}
    {diagram ? <>
      {diagram.nodes.length ? <RepoAtlasDiagramView key={snapshot?.id} diagram={diagram} sourceUrl={sourceUrl}/> : <p className="atlas-notice">No source files were mapped.</p>}
    </> : <div className="atlas-empty">
      {active(job?.status) || generate.isPending ? <><Loader2 size={24} className="animate-spin"/><h2>Preparing the architecture map</h2><p>The worker is reading the repository and its source connections.</p></> : <><Code2 size={24}/><h2>{snapshot ? "Update the architecture map" : "Map this repository"}</h2><p>{snapshot ? "Refresh the map to view individual source files and their connections." : "Generate a map from the repository’s source files."}</p><button className="atlas-action atlas-primary" disabled={waitSeconds > 0} onClick={() => generate.mutate()}>{waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Generate map"}</button></>}
    </div>}
    {graph && <section id="repository-overview" className="atlas-overview">
      <h2>How {response.repository.fullName} works</h2>
      <p>{graph.overview}</p>
      <details className="atlas-accuracy"><summary>Notes on accuracy</summary><p>Source links point to commit {snapshot?.commit_sha.slice(0, 8)}. Connection labels describe inferred source usage where available. Select a line to see its source evidence. Unresolved behavior may require manual review. {graph.diagram?.truncated ? "The diagram shows a bounded selection of files and connections." : ""}</p></details>
      {graph.diagram?.nodes.some((node) => node.entryPoint) && <div className="atlas-entry-points"><h3>Main entry points</h3><div>{graph.diagram.nodes.filter((node) => node.entryPoint).map((node) => <a key={node.id} href={sourceUrl(node.path)} target="_blank" rel="noreferrer"><code>{node.path}</code><span>{node.title}</span></a>)}</div></div>}
      <details className="atlas-accordion"><summary>Components <span>{graph.diagram?.nodes.length ?? 0}</span><ChevronDown size={16}/></summary>
        <div className="atlas-component-group">{graph.diagram?.nodes.map((node) => <a key={node.id} href={sourceUrl(node.path)} target="_blank" rel="noreferrer"><strong>{node.title}</strong><code>{node.path}</code></a>)}</div>
      </details>
      <details className="atlas-accordion"><summary>Connections <span>{graph.diagram?.edges.length ?? 0}</span><ChevronDown size={16}/></summary>
        <div className="atlas-component-group">{graph.diagram?.edges.map((edge) => <div className="atlas-connection" key={edge.id}><a href={sourceUrl(edge.source)} target="_blank" rel="noreferrer">{edge.source}</a><span>{edge.label}</span><a href={sourceUrl(edge.target)} target="_blank" rel="noreferrer">{edge.target}</a></div>)}</div>
      </details>
      {graph.warnings.map((warning) => <p className="atlas-notice" key={warning}>{warning}</p>)}
      <nav className="atlas-related" aria-label="Repository sections">{[["Tasks", "/tasks"], ["Pull requests", "/pull-requests"], ["Contributors", "/contributors"], ["Activity", "/activity"]].map(([label, path]) => <Link key={label} to={path + repoQuery}>{label}</Link>)}</nav>
    </section>}
    {contextOpen && graph && snapshot && <ContextExportPanel graph={graph} repository={response.repository.fullName}
      commit={snapshot.commit_sha} loadFiles={loadContextFiles} onClose={closeContext}/>}
  </div>;
}
