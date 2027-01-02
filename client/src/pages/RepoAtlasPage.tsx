import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Code2, Copy, Download, ExternalLink, FileDown, ImageDown, Info, Loader2, RefreshCw, X } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { advancePublicRepoAtlas, advanceRepoAtlas, exportRepositoryContext, generatePublicRepoAtlas, generateRepoAtlas, getPublicRepoAtlas, getRepoAtlas, type RepoAtlasResponse } from "../api/repoAtlas";
import { ApiError } from "../lib/api";
import RepoAtlasDiagramView from "../components/repo-atlas/RepoAtlasDiagram";
import type { DiagramLayout } from "../components/repo-atlas/diagram-layout";
import {
  buildExportFilename,
  buildMermaidLiveUrl,
  copyTextToClipboard,
  detectDocumentTheme,
  downloadBlob,
  downloadText,
  renderSvgToPngBlob,
  serializeDiagramMermaid,
  serializeDiagramSvg,
} from "../components/repo-atlas/diagram-export";
import ContextExportPanel from "../components/repo-atlas/ContextExportPanel";
import { withEdgeKind } from "../components/repo-atlas/edge-kind";

const active = (status?: string | null) => status === "QUEUED" || status === "RUNNING";

function failedJobMessage(job: { stage?: string | null; error_message?: string | null }) {
  if (job.stage === "AI_FAILED") {
    return "AI enhancement failed after retries. A static fallback may still be available below. " + (job.error_message || "Try again later.");
  }
  if (job.stage === "QUEUE_UNAVAILABLE") {
    return "Architecture map queue is unavailable. Start Redis and the RepoAtlas worker, then retry.";
  }
  if (job.stage === "WORKER_UNAVAILABLE") {
    return job.error_message || "Architecture map worker did not pick up this job in time. Ensure Redis and the RepoAtlas worker are running, then retry.";
  }
  return "Map generation failed. " + (job.error_message || "Try again when the RepoAtlas worker is running.");
}

export default function RepoAtlasPage() {
  const { currentWorkspace } = useWorkspace();
  const { repositoryId = "", owner = "", name = "", repo = "", branch = "" } = useParams();
  const repoParam = name || repo;
  const isPublic = Boolean(owner && repoParam);
  const workspaceId = currentWorkspace?.id ?? "";
  const queryClient = useQueryClient();
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [currentLayout, setCurrentLayout] = useState<DiagramLayout | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const closeContext = useCallback(() => setContextOpen(false), []);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [geminiConsentChoice, setGeminiConsentChoice] = useState<{ scope: string; allowed: boolean } | null>(null);
  const [analysisMode, setAnalysisMode] = useState<"STATIC" | "AI_ENHANCED">("STATIC");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const geminiApiKeyRef = useRef("");
  useEffect(() => { geminiApiKeyRef.current = geminiApiKey; }, [geminiApiKey]);
  const [resumePolling, setResumePolling] = useState(0);
  const [pollingStoppedForJob, setPollingStoppedForJob] = useState<string | null>(null);
  const handledRateErrors = useRef(new WeakSet<Error>());
  const idempotencyKey = useRef<{ scope: string; key: string } | null>(null);
  const consentScope = `${workspaceId}:${repositoryId}:${owner}:${repoParam}:${branch}`;
  const geminiConsent = geminiConsentChoice?.scope === consentScope && geminiConsentChoice.allowed;
  const exportRootRef = useRef<HTMLDivElement>(null);
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const queryKey = useMemo(() => isPublic ? ["repo-atlas-public", owner, repoParam, branch || "default"] : ["repo-atlas", workspaceId, repositoryId], [isPublic, owner, repoParam, branch, workspaceId, repositoryId]);
  const query = useQuery({
    queryKey,
    queryFn: () => isPublic ? getPublicRepoAtlas(owner, repoParam, branch || undefined) : getRepoAtlas(workspaceId, repositoryId),
    enabled: isPublic || Boolean(workspaceId && repositoryId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 429) && count < 2,
    refetchOnReconnect: false,
    refetchInterval: false,
  });
  const generate = useMutation({
    mutationFn: () => {
      if (!idempotencyKey.current || idempotencyKey.current.scope !== consentScope) idempotencyKey.current = { scope: consentScope, key: globalThis.crypto.randomUUID() };
      const key = idempotencyKey.current.key;
      return isPublic
        ? generatePublicRepoAtlas(owner, repoParam, branch || undefined, key, { mode: analysisMode })
        : generateRepoAtlas(workspaceId, repositoryId, { mode: analysisMode, allowGemini: geminiConsent, idempotencyKey: key });
    },
    onSuccess: ({ job }) => {
      idempotencyKey.current = null;
      queryClient.setQueryData<RepoAtlasResponse>(queryKey, (previous) => previous ? { ...previous, job } : previous);
      setPollingStoppedForJob(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey }); },
  });
  const response = query.data;
  const snapshot = response?.snapshot;
  const graph = snapshot?.graph;
  const job = response?.job;
  const effectiveGeminiConsent = active(job?.status) ? job?.gemini_consent === true : geminiConsent;
  const canStartSelectedMode = analysisMode !== "AI_ENHANCED" || response?.repository.visibility !== "private" || effectiveGeminiConsent;
  const jobId = job?.id;
  const jobIsActive = active(job?.status);
  const processingMode = job?.processing_mode;
  const pollingStopped = pollingStoppedForJob === jobId;
  useEffect(() => {
    if (!jobId || !jobIsActive) return;
    let cancelled = false;
    let attempt = 0;
    const startedAt = Date.now();
    const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const run = async () => {
      while (!cancelled) {
        if (Date.now() - startedAt >= 5 * 60_000) { setPollingStoppedForJob(jobId); return; }
        let serverRetryDelay = 0;
        try {
          const perRunKey = geminiApiKeyRef.current.trim();
          const result = isPublic ? await advancePublicRepoAtlas(jobId, perRunKey || undefined) : await advanceRepoAtlas(workspaceId, jobId, perRunKey || undefined);
          if (result.job.next_retry_at) serverRetryDelay = Math.max(0, new Date(result.job.next_retry_at).getTime() - Date.now());
          if (result.job.status === "COMPLETED" || result.job.status === "FAILED") setGeminiApiKey("");
          await queryClient.invalidateQueries({ queryKey });
        } catch (error) {
          if (error instanceof ApiError) serverRetryDelay = error.retryAfterMs ?? 0;
          if (!cancelled) await queryClient.invalidateQueries({ queryKey });
        }
        const delay = Math.max(serverRetryDelay, Math.min(1_500 * 2 ** Math.min(attempt, 4), 20_000));
        attempt += 1;
        await pause(delay);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [jobId, jobIsActive, processingMode, isPublic, workspaceId, queryClient, queryKey, resumePolling]);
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
  const hasDiagram = Boolean(diagram && diagram.nodes.length > 0);
  const activeLayout = hasDiagram ? currentLayout : null;
  const closeExportMenu = useCallback((returnFocus = false) => {
    setExportOpen(false);
    if (returnFocus) exportTriggerRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!exportOpen) return;
    const firstItem = exportMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    firstItem?.focus();
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !exportRootRef.current?.contains(event.target)) {
        closeExportMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeExportMenu(true);
        return;
      }
      const items = Array.from(
        exportMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );
      if (!items.length) return;
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[(currentIndex + 1 + items.length) % items.length]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        items[(currentIndex - 1 + items.length) % items.length]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [exportOpen, closeExportMenu]);

  const showStatus = (text: string, isError = false) => {
    setMessage(text);
    setMessageIsError(isError);
  };
  const downloadSvg = (repoName: string) => {
    if (!activeLayout) return;
    try {
      const svg = serializeDiagramSvg(activeLayout, {
        theme: detectDocumentTheme(),
        title: `${response?.repository.fullName ?? repoName} architecture diagram`,
      });
      const filename = buildExportFilename(repoName, snapshot?.commit_sha, "svg");
      downloadText(svg, filename, "image/svg+xml;charset=utf-8");
      showStatus(`Downloaded ${filename}.`);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Could not export SVG diagram.", true);
    } finally {
      closeExportMenu(true);
    }
  };
  const downloadPng = async (repoName: string) => {
    if (!activeLayout || exportingPng) return;
    setExportingPng(true);
    try {
      const svg = serializeDiagramSvg(activeLayout, {
        theme: detectDocumentTheme(),
        title: `${response?.repository.fullName ?? repoName} architecture diagram`,
      });
      const blob = await renderSvgToPngBlob(svg, activeLayout.width, activeLayout.height);
      const filename = buildExportFilename(repoName, snapshot?.commit_sha, "png");
      downloadBlob(blob, filename);
      showStatus(`Downloaded ${filename}.`);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Could not export PNG diagram.", true);
    } finally {
      setExportingPng(false);
      closeExportMenu(true);
    }
  };
  const downloadMermaid = (repoName: string) => {
    if (!diagram) return;
    try {
      const filename = buildExportFilename(repoName, snapshot?.commit_sha, "mmd");
      downloadText(serializeDiagramMermaid(diagram), filename, "text/plain;charset=utf-8");
      showStatus(`Downloaded ${filename}.`);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Could not download Mermaid file.", true);
    } finally {
      closeExportMenu(true);
    }
  };
  const copyMermaid = async () => {
    if (!diagram) return;
    try {
      await copyTextToClipboard(serializeDiagramMermaid(diagram));
      showStatus("Mermaid diagram copied.");
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Clipboard unavailable. Use Download .mmd instead.", true);
    } finally {
      closeExportMenu(true);
    }
  };
  const editMermaid = () => {
    if (!diagram) return;
    window.open(buildMermaidLiveUrl(diagram, detectDocumentTheme()), "_blank", "noopener,noreferrer");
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
        <div ref={exportRootRef} className="relative">
          <button
            ref={exportTriggerRef}
            type="button"
            className="atlas-action"
            disabled={!hasDiagram || exportingPng}
            onClick={() => setExportOpen((value) => !value)}
            aria-expanded={exportOpen}
            aria-haspopup="menu"
          >
            {exportingPng ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}
            Export
            <ChevronDown size={14}/>
          </button>
          {exportOpen && <div ref={exportMenuRef} role="menu" aria-label="Export diagram" className="atlas-menu">
            <div className="atlas-menu-group-label" role="presentation">Current view</div>
            <button type="button" role="menuitem" disabled={!activeLayout || exportingPng} onClick={() => downloadSvg(repoName)}><Download size={15}/>Download SVG</button>
            <button type="button" role="menuitem" disabled={!activeLayout || exportingPng} onClick={() => void downloadPng(repoName)}>{exportingPng ? <Loader2 size={15} className="animate-spin"/> : <ImageDown size={15}/>}{exportingPng ? "Exporting PNG…" : "Download PNG"}</button>
            <div className="atlas-menu-divider" role="separator"/>
            <div className="atlas-menu-group-label" role="presentation">Full diagram</div>
            <button type="button" role="menuitem" onClick={() => void copyMermaid()}><Copy size={15}/>Copy Mermaid</button>
            <button type="button" role="menuitem" onClick={() => downloadMermaid(repoName)}><Download size={15}/>Download .mmd</button>
          </div>}
        </div>
        <button className="atlas-action" onClick={editMermaid} disabled={!hasDiagram}><Code2 size={16}/>Edit in Mermaid<ExternalLink size={13}/></button>
        {snapshot && <button className="atlas-action atlas-primary" onClick={() => generate.mutate()} disabled={generate.isPending || active(job?.status) || waitSeconds > 0 || !canStartSelectedMode}>{generate.isPending || active(job?.status) ? <Loader2 size={16} className="animate-spin"/> : <RefreshCw size={16}/>} {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Regenerate"}</button>}
      </div>
    </header>
    {generate.error instanceof Error && <p role="alert" className="atlas-notice">{generate.error.message}</p>}
    {query.isError && <div role="alert" className="atlas-notice">{query.error instanceof Error ? query.error.message : "Map updates could not be loaded."} <button className="underline" disabled={waitSeconds > 0} onClick={() => void query.refetch()}>{waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Retry updates"}</button></div>}
    {response.repository.visibility === "private" && <div className="atlas-notice">
      <label className="flex items-start gap-2"><input type="checkbox" disabled={active(job?.status)} checked={effectiveGeminiConsent} onChange={(event) => setGeminiConsentChoice({ scope: consentScope, allowed: event.target.checked })} />
        <span>Allow Gemini enhancement for this private repository. This sends its architecture graph and selected README/manifest excerpts to Google. Free-tier submissions may be used to improve Google products.</span>
      </label>
      {!geminiConsent && <p className="mt-2">Without this choice, Architecture uses local static analysis and sends no private repository content to Gemini.</p>}
    </div>}
    <section className="atlas-notice" aria-label="Architecture analysis mode">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Analysis mode</strong>
        <button type="button" className={`atlas-action ${analysisMode === "STATIC" ? "atlas-primary" : ""}`} disabled={active(job?.status)} aria-pressed={analysisMode === "STATIC"} onClick={() => { setAnalysisMode("STATIC"); setGeminiApiKey(""); }}>Static</button>
        <button type="button" className={`atlas-action ${analysisMode === "AI_ENHANCED" ? "atlas-primary" : ""}`} disabled={active(job?.status)} aria-pressed={analysisMode === "AI_ENHANCED"} onClick={() => setAnalysisMode("AI_ENHANCED")}>AI-enhanced</button>
      </div>
      <p className="mt-2">{analysisMode === "STATIC" ? "Uses repository structure only. No repository content is sent to Gemini." : "Gemini refines the saved static map. A static map remains available if Gemini is unavailable."}</p>
      {analysisMode === "AI_ENHANCED" && <label className="mt-3 block">
        <span className="mb-1 block">Use your own Gemini API key (optional)</span>
        <input className="w-full rounded border px-3 py-2" type="password" autoComplete="new-password" spellCheck={false} value={geminiApiKey} onChange={(event) => setGeminiApiKey(event.target.value)} placeholder="Uses GitCollab’s Gemini key when blank" />
        <span className="mt-1 block text-sm">Used only for this run and sent over the secure API connection. GitCollab does not store or log it.</span>
      </label>}
      {!canStartSelectedMode && <p role="alert" className="mt-2">Confirm private repository sharing above before starting AI enhancement.</p>}
    </section>
    {job?.status === "FAILED" && <div role="alert" className="atlas-notice flex flex-wrap items-center justify-between gap-3">
      <span>{failedJobMessage(job)}</span>
      <button className="atlas-action" disabled={generate.isPending || active(job.status) || waitSeconds > 0 || !canStartSelectedMode} onClick={() => generate.mutate()}>
        {generate.isPending ? <Loader2 size={15} className="animate-spin"/> : <RefreshCw size={15}/>} {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Retry"}
      </button>
    </div>}
    {active(job?.status) && <p role="status" className="atlas-notice">{job?.processing_mode === "LEGACY_REDIS" ? "Resuming this saved job with the current processor…" : job?.stage === "ENHANCING_AI" || job?.stage === "AI_RETRYING" ? "Applying Gemini enhancement in a bounded step…" : "Preparing the static architecture in a bounded step…"}</p>}
    {pollingStopped && active(job?.status) && <p role="status" className="atlas-notice">Automatic processing paused after five minutes. Your job is saved and can resume safely. <button className="underline" onClick={() => { setPollingStoppedForJob(null); setResumePolling((value) => value + 1); }}>Resume processing</button></p>}
    {snapshot && snapshot.analysis_mode === "AI_ENHANCED" && <p role="status" className="atlas-notice">AI-enhanced Architecture is ready.</p>}
    {snapshot && snapshot.analysis_mode === "STATIC_FALLBACK" && <p role="status" className="atlas-notice">Static fallback Architecture is ready; Gemini enhancement was unavailable. This result is not AI-enhanced.</p>}
    {snapshot && snapshot.analysis_mode !== "AI_ENHANCED" && snapshot.analysis_mode !== "STATIC_FALLBACK" && <p role="status" className="atlas-notice">Static Architecture is ready without AI enhancement.{response.repository.visibility === "private" && !geminiConsent ? " No private repository content was sent to Gemini." : ""}</p>}
    {message && <div role={messageIsError ? "alert" : "status"} className={"atlas-notice flex items-center justify-between gap-3" + (messageIsError ? " atlas-notice-error" : "")}>{message}<button onClick={() => { setMessage(""); setMessageIsError(false); }} aria-label="Dismiss message"><X size={15}/></button></div>}
    {graph && graph.schemaVersion < 7 && <div className="atlas-notice flex flex-wrap items-center justify-between gap-3">
      <span>This map uses an older snapshot. Regenerate it for detailed connection labels and line styles.</span>
      <button className="atlas-action" disabled={generate.isPending || active(job?.status) || waitSeconds > 0} onClick={() => generate.mutate()}>
        <RefreshCw size={15}/> {waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Regenerate map"}
      </button>
    </div>}
    {diagram ? <>
      {diagram.nodes.length ? <RepoAtlasDiagramView key={snapshot?.id} diagram={diagram} sourceUrl={sourceUrl} onLayoutChange={setCurrentLayout}/> : <p className="atlas-notice">No source files were mapped.</p>}
    </> : <div className="atlas-empty">
      {active(job?.status) || generate.isPending ? <><Loader2 size={24} className="animate-spin"/><h2>{job?.stage === "ENHANCING_AI" ? "Enhancing the architecture" : "Preparing the architecture map"}</h2><p>{job?.stage === "ENHANCING_AI" ? "Gemini is refining the static analysis." : job?.stage === "AI_RETRYING" ? "Retrying the Gemini request." : "The worker is reading the repository and its source connections."}</p></> : <><Code2 size={24}/><h2>{snapshot ? "Update the architecture map" : "Map this repository"}</h2><p>{snapshot ? "The saved map stays here until you regenerate it." : "Generate a map from the repository’s source files."}</p><button className="atlas-action atlas-primary" disabled={waitSeconds > 0 || !canStartSelectedMode} onClick={() => generate.mutate()}>{waitSeconds > 0 ? "Retry in " + waitSeconds + "s" : "Generate map"}</button></>}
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
        <div className="atlas-component-group">{graph.diagram?.edges.map((edge) => <div className="atlas-connection" key={edge.id}><a href={sourceUrl(edge.source)} target="_blank" rel="noreferrer">{edge.source}</a><span>{withEdgeKind(edge.label, edge.kind)}</span><a href={sourceUrl(edge.target)} target="_blank" rel="noreferrer">{edge.target}</a></div>)}</div>
      </details>
      {graph.warnings.map((warning) => <p className="atlas-notice" key={warning}>{warning}</p>)}
      <nav className="atlas-related" aria-label="Repository sections">{[["Tasks", "/tasks"], ["Pull requests", "/pull-requests"], ["Contributors", "/contributors"], ["Activity", "/activity"]].map(([label, path]) => <Link key={label} to={path + repoQuery}>{label}</Link>)}</nav>
    </section>}
    {contextOpen && graph && snapshot && <ContextExportPanel graph={graph} repository={response.repository.fullName}
      commit={snapshot.commit_sha} loadFiles={loadContextFiles} onClose={closeContext}/>}
  </div>;
}
