import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Clipboard, ExternalLink, FileCode2, Info, Loader2, Network } from "lucide-react";
import { getPublicIssueContext, type PublicIssueContextResponse } from "../api/repoAtlas";
import { formatPublicIssueContextMarkdown } from "../lib/publicIssueContextExport";

function CopyIssueContext({ context }: { context: PublicIssueContextResponse }) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const markdown = formatPublicIssueContextMarkdown(context);

  const copy = async () => {
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(markdown);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        className="gc-button gc-button-light disabled:opacity-60"
        onClick={() => void copy()}
        disabled={status === "copying"}
      >
        <Clipboard className="h-3.5 w-3.5" aria-hidden="true" />
        Copy Context (Markdown)
      </button>
      <p role="status" className="text-xs font-medium text-slate-700">
        {status === "copying" ? "Copying…" : status === "copied" ? "Issue context copied to clipboard." :
          status === "failed" ? "Clipboard access failed. Select and copy the Markdown below." : ""}
      </p>
      {status === "failed" && (
        <textarea
          aria-label="Issue context Markdown"
          readOnly
          value={markdown}
          onFocus={(event) => event.currentTarget.select()}
          className="w-full min-w-0 rounded border border-slate-300 bg-white p-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-purple-600"
          rows={5}
        />
      )}
    </div>
  );
}

export default function PublicIssueContextPage() {
  const { owner = "", repo = "", number = "" } = useParams();
  const issueNumber = Number(number);
  const valid = Boolean(owner && repo && Number.isSafeInteger(issueNumber) && issueNumber > 0);

  const query = useQuery({
    queryKey: ["public-issue-context", owner, repo, issueNumber],
    queryFn: () => getPublicIssueContext(owner, repo, issueNumber),
    enabled: valid,
  });

  if (!valid) {
    return (
      <div className="gc-context-result-page rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        Invalid repository or issue number.
      </div>
    );
  }

  if (query.isLoading) {
    return (
      <div className="gc-context-result-page flex flex-col items-center justify-center py-20 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-orange-800" />
        <p className="mt-3 text-sm text-slate-500">Loading issue context…</p>
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="gc-context-result-page rounded-2xl border border-[#EAE7F2] bg-white p-6 shadow-sm">
        <p role="alert" className="text-sm font-medium text-rose-700">
          {query.error instanceof Error ? query.error.message : "Could not load issue context."}
        </p>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          className="gc-button gc-button-light mt-4 disabled:opacity-60"
        >
          {query.isFetching ? "Retrying…" : "Retry"}
        </button>
      </div>
    );
  }

  const { repository, issue, architecture } = query.data;
  const repoPath = `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  return (
    <div className="gc-context-result-page space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to={repoPath} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-orange-800 dark:text-slate-300">
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to {repository.fullName} Architecture</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={repoPath}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Network className="h-3.5 w-3.5" />
            Architecture
          </Link>
          <a
            href={issue.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-orange-700"
          >
            <span>View on GitHub</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Issue details */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold uppercase text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            {issue.state}
          </span>
          <code>{repository.fullName}#{issue.number}</code>
          {issue.author && <span>opened by @{issue.author.login}</span>}
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
          {issue.title}
        </h1>
        {issue.labels.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {issue.labels.map((label) => (
              <span
                key={label.name}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {label.name}
              </span>
            ))}
          </div>
        )}
        <div className="mt-4">
          <CopyIssueContext key={repository.fullName + "#" + issue.number} context={query.data} />
        </div>
        {issue.body ? (
          <pre className="mt-5 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-sans text-sm leading-6 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {issue.body}
          </pre>
        ) : (
          <p className="mt-4 text-sm italic text-slate-500">No issue description provided on GitHub.</p>
        )}
      </section>

      {/* Architecture Context */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <FileCode2 className="h-5 w-5 text-orange-800" />
          <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Code Context</h2>
        </div>

        {!architecture.hasSnapshot ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              No Architecture snapshot has been generated for <code>{repository.fullName}</code> yet, so file-level suggestions are unavailable.
            </p>
            <Link
              to={repoPath}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-orange-700"
            >
              <Network className="h-3.5 w-3.5" />
              Generate Architecture first
            </Link>
          </div>
        ) : architecture.suggestedModules.length === 0 ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              No reliable file or module mapping was found from the current Architecture snapshot ({architecture.commitSha?.slice(0, 7)}). Explore the full repository Architecture to locate starting points manually.
            </p>
            <Link to={repoPath} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-orange-800 hover:underline dark:text-orange-400">
              Open Architecture
            </Link>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Info className="h-3.5 w-3.5 text-orange-800" />
              Suggested starting points below are heuristic matches against commit{" "}
              <code>{architecture.commitSha?.slice(0, 7)}</code> and should be verified manually.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {architecture.suggestedModules.map((mod) => (
                <article
                  key={mod.moduleId}
                  className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                >
                  <h3 className="font-semibold text-slate-900 dark:text-white">{mod.label}</h3>
                  {mod.description && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{mod.description}</p>
                  )}
                  <div className="mt-3 space-y-1">
                    {mod.relevantFiles.map((filePath) => (
                      <a
                        key={filePath}
                        href={`${repository.htmlUrl}/blob/${encodeURIComponent(architecture.commitSha || "HEAD")}/${filePath}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-orange-50 hover:text-orange-800 dark:bg-slate-950 dark:text-slate-300"
                      >
                        <code className="truncate">{filePath}</code>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
