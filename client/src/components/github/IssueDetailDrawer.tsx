
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  X,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  FolderGit2,
  Tag,
  Sparkles,
  HelpCircle,
  FileCode2,
  ListOrdered,
  Loader2,
  AlertCircle,
  ChevronRight,
} from "lucide-react";
import { Link } from "react-router-dom";
import { getIssueDetail, type DiscoveryIssue } from "../../api/githubDiscovery";
import { getRepoAtlas, getTaskCodeLinks, saveTaskCodeLinks } from "../../api/repoAtlas";
import { useWorkspace } from "../../context/WorkspaceContext";

interface IssueDetailDrawerProps {
  issue: DiscoveryIssue | null;
  onClose: () => void;
  onToggleSave: (issue: DiscoveryIssue) => void;
}

function IssueDetailDrawerContent({
  issue,
  onClose,
  onToggleSave,
}: {
  issue: DiscoveryIssue;
  onClose: () => void;
  onToggleSave: (issue: DiscoveryIssue) => void;
}) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["github-issue-detail", issue.repository_owner, issue.repository_name, issue.number],
    queryFn: () => getIssueDetail(issue.repository_owner, issue.repository_name, issue.number),
    staleTime: 60_000,
  });

  const detail = data?.issue;
  const { currentWorkspace } = useWorkspace();
  const queryClient = useQueryClient();
  const repositoryId = detail?.repository.collabSpaceRepositoryId ?? "";
  const codeLinksKey = `collabspace:issue-code-links:${issue.repository_full_name}#${issue.number}`;
  const [localCodePaths, setLocalCodePaths] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(codeLinksKey) ?? "[]") as string[]; } catch { return []; }
  });
  const atlas = useQuery({
    queryKey: ["repo-atlas", currentWorkspace?.id, repositoryId],
    queryFn: () => getRepoAtlas(currentWorkspace!.id, repositoryId),
    enabled: Boolean(currentWorkspace?.id && repositoryId),
    staleTime: 60_000,
  });
  const taskLinksQuery = useQuery({ queryKey: ["repo-atlas-task-code-links", currentWorkspace?.id, repositoryId, issue.number], queryFn: () => getTaskCodeLinks(currentWorkspace!.id, repositoryId, issue.number), enabled: Boolean(currentWorkspace?.id && repositoryId) });
  const saveLinks = useMutation({ mutationFn: (next: string[]) => {
    const nodes = atlas.data?.snapshot?.graph.nodes ?? [];
    return saveTaskCodeLinks(currentWorkspace!.id, repositoryId, issue.number, next.flatMap((moduleId) => {
      const node = nodes.find((item) => item.id === moduleId);
      return node ? node.filePaths.slice(0, 3).map((filePath) => ({ moduleId, filePath })) : [];
    }));
  }, onSuccess: (links) => { queryClient.setQueryData(["repo-atlas-task-code-links", currentWorkspace?.id, repositoryId, issue.number], links); } });
  const savedCodePaths = repositoryId ? [...new Set((taskLinksQuery.data ?? []).map((link) => link.module_id))] : localCodePaths;
  const toggleCodePath = (path: string) => {
    const next = savedCodePaths.includes(path) ? savedCodePaths.filter((item) => item !== path) : [...savedCodePaths, path];
    if (repositoryId) saveLinks.mutate(next);
    else { setLocalCodePaths(next); localStorage.setItem(codeLinksKey, JSON.stringify(next)); }
  };
  const suggestions = atlas.data?.snapshot?.graph.nodes.map((node) => {
    const terms = `${issue.title} ${issue.body ?? ""} ${detail?.contributionPrep.potentialAreas.join(" ") ?? ""}`.toLowerCase().split(/[^a-z0-9_./-]+/).filter((term) => term.length > 2);
    const matches = [...new Set(terms)].filter((term) => node.label.toLowerCase().includes(term) || node.filePaths.some((path) => path.toLowerCase().includes(term)));
    return { node, matches };
  }).filter((item) => item.matches.length).sort((a, b) => b.matches.length - a.matches.length).slice(0, 3) ?? [];

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs transition-opacity animate-in fade-in">
      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div className="w-screen max-w-2xl bg-white shadow-2xl flex flex-col border-l border-slate-200">
          {/* Top Bar */}
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <FolderGit2 size={15} className="text-violet-600" />
              <span>{issue.repository_full_name}</span>
              <span className="text-slate-300">/</span>
              <span className="font-mono text-slate-800">#{issue.number}</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => onToggleSave(issue)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  issue.isSaved
                    ? "bg-violet-100 text-violet-800 hover:bg-violet-200"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {issue.isSaved ? <BookmarkCheck size={14} className="text-violet-700" /> : <Bookmark size={14} />}
                <span>{issue.isSaved ? "Saved" : "Save"}</span>
              </button>

              <a
                href={issue.html_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 transition-colors"
              >
                <ExternalLink size={14} />
                <span>GitHub</span>
              </a>

              <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors ml-1"
                aria-label="Close detail view"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            {/* Title & Status */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    issue.state === "open"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-purple-100 text-purple-800"
                  }`}
                >
                  <CheckCircle2 size={12} />
                  {issue.state === "open" ? "Open Issue" : "Closed"}
                </span>

                <span className="text-xs text-slate-500">
                  Opened by <strong className="text-slate-700">{issue.user?.login || "contributor"}</strong>
                </span>
              </div>

              <h2 className="text-xl font-bold tracking-tight text-slate-900">
                {issue.title}
              </h2>
            </div>

            {/* AI Contribution Preparation Section */}
            {isLoading ? (
              <div className="rounded-2xl border border-violet-100 bg-violet-50/40 p-6 text-center text-sm text-slate-500">
                <Loader2 size={24} className="animate-spin mx-auto text-violet-600 mb-2" />
                <p>Generating AI contribution analysis & preparation guidelines...</p>
              </div>
            ) : isError ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 flex items-start gap-2">
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Could not load live preparation notes from GitHub.</p>
                  <p className="mt-0.5 text-amber-700">{error?.message || "Please check your network or GitHub rate limits."}</p>
                </div>
              </div>
            ) : detail ? (
              <div className="space-y-4">
                {repositoryId && atlas.data?.snapshot && suggestions.length > 0 && (
                  <section className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-[var(--cs-blue-border)] dark:bg-[var(--cs-blue-wash)]">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-blue-950 dark:text-[var(--cs-blue-text)]"><FileCode2 size={15}/>Suggested areas</h3>
                      <Link to={`/repositories/${repositoryId}/architecture`} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:text-blue-950 dark:text-[var(--cs-blue-text)]">Open map<ChevronRight size={13}/></Link>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-[var(--cs-text-muted)]">Text-based suggestions only; this is not a confirmed impact analysis.</p>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-[var(--cs-text-muted)]">Use “Link to task” to save a code area for this issue in this browser. Linked paths can be opened at the analyzed commit.</p>
                    <div className="mt-3 space-y-2">{suggestions.map(({ node, matches }) => <div key={node.id} className="rounded-lg border border-blue-100 bg-white/80 px-3 py-2 dark:border-[var(--cs-border)] dark:bg-[var(--cs-surface)]"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-800 dark:text-[var(--cs-text-primary)]">{node.label}</p><button type="button" onClick={() => toggleCodePath(node.id)} className="rounded-lg border border-blue-200 px-2 py-1 text-[10px] font-semibold text-blue-800">{savedCodePaths.includes(node.id) ? "Linked to task" : "Link to task"}</button></div><p className="mt-1 text-[11px] text-slate-500 dark:text-[var(--cs-text-muted)]">Suggested from matching words: {matches.slice(0, 3).join(", ")}.</p><div className="mt-1 flex flex-wrap gap-1">{node.filePaths.slice(0, 2).map((path) => <a key={path} href={`https://github.com/${encodeURIComponent(issue.repository_owner)}/${encodeURIComponent(issue.repository_name)}/blob/${encodeURIComponent(atlas.data?.snapshot?.commit_sha ?? "HEAD")}/${path.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noreferrer" className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-blue-700 underline dark:bg-[var(--cs-surface-muted)]">{path}</a>)}</div></div>)}</div>
                  </section>
                )}
                {/* CollabSpace Connection Banner */}
                {!detail.repository.userIsMember && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[var(--cs-border)] dark:bg-[var(--cs-surface-muted)]">
                    <p className="text-xs text-slate-600 dark:text-[var(--cs-text-secondary)]">Want to explore the code layout before contributing?</p>
                    <Link to={`/repositories/public/${encodeURIComponent(detail.repository.owner)}/${encodeURIComponent(detail.repository.name)}/architecture`} className="shrink-0 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-[var(--cs-violet-text)]">Map public repo</Link>
                  </div>
                )}
                {detail.repository.isCollabSpaceConnected && (
                  <div className="rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50 to-purple-50 p-4 flex items-center justify-between">
                    <div>
                      <span className="inline-block rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider mb-1">
                        Connected in CollabSpace
                      </span>
                      <p className="text-xs font-medium text-violet-950">
                        {detail.repository.userIsMember
                          ? "You are a member of this repository in CollabSpace."
                          : "This repository is active on CollabSpace. You can join the contribution team."}
                      </p>
                    </div>

                    {detail.repository.collabSpaceRepositoryId && (
                      <Link
                        to={`/repositories/${detail.repository.collabSpaceRepositoryId}/architecture`}
                        className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 shadow-xs shrink-0"
                      >
                        View in CollabSpace
                        <ChevronRight size={14} />
                      </Link>
                    )}
                  </div>
                )}

                {/* AI Contribution Prep Card */}
                <div className="rounded-2xl border border-violet-200/80 bg-violet-50/40 p-5 space-y-4">
                  <div className="flex items-center gap-2 text-violet-950 font-bold text-sm">
                    <Sparkles size={16} className="text-violet-600" />
                    <span>AI Contribution Preparation</span>
                  </div>

                  {/* Summary */}
                  <p className="text-xs leading-relaxed text-slate-700 bg-white/80 p-3 rounded-xl border border-violet-100">
                    {detail.contributionPrep.summary}
                  </p>

                  {/* Suggested First Steps */}
                  <div>
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-2">
                      <ListOrdered size={14} className="text-violet-600" />
                      Suggested First Steps
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {detail.contributionPrep.suggestedFirstSteps.map((step, idx) => (
                        <li key={idx} className="flex items-start gap-2 bg-white/80 rounded-lg p-2 border border-violet-100/60">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[10px] font-bold text-violet-800">
                            {idx + 1}
                          </span>
                          <span className="leading-snug">{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Technical Requirements & Questions to Clarify */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="bg-white/80 p-3 rounded-xl border border-violet-100/60">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
                        <FileCode2 size={13} className="text-slate-500" />
                        Requirements
                      </h4>
                      <ul className="space-y-1 text-[11px] text-slate-600 list-disc list-inside">
                        {detail.contributionPrep.technicalRequirements.map((req, idx) => (
                          <li key={idx}>{req}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="bg-white/80 p-3 rounded-xl border border-violet-100/60">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
                        <HelpCircle size={13} className="text-slate-500" />
                        Questions to Clarify
                      </h4>
                      <ul className="space-y-1 text-[11px] text-slate-600 list-disc list-inside">
                        {detail.contributionPrep.questionsToClarify.map((q, idx) => (
                          <li key={idx}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Potential Areas / Files */}
                  {detail.contributionPrep.potentialAreas.length > 0 && (
                    <div className="text-xs">
                      <span className="font-semibold text-slate-700 mr-2">Target Files / Areas:</span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {detail.contributionPrep.potentialAreas.map((area, idx) => (
                          <span
                            key={idx}
                            className="rounded-md bg-slate-100 font-mono text-[11px] text-slate-800 px-2 py-0.5"
                          >
                            {area}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* Labels */}
            {issue.labels.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Labels
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {issue.labels.map((label) => (
                    <span
                      key={label.name}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200/80 px-2.5 py-1 text-xs font-medium text-slate-700"
                    >
                      <Tag size={12} className="text-slate-400" />
                      {label.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Issue Description Body */}
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Issue Description
              </h4>
              <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-5 text-sm text-slate-800 whitespace-pre-wrap font-sans leading-relaxed break-words max-h-96 overflow-y-auto">
                {issue.body ? issue.body : <p className="italic text-slate-400">No description provided in this issue.</p>}
              </div>
            </div>

            {/* Comments Thread Preview */}
            {detail && detail.commentsList && detail.commentsList.length > 0 && (
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Discussion ({detail.commentsList.length} comments)
                </h4>
                <div className="space-y-3">
                  {detail.commentsList.map((comment) => (
                    <div key={comment.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-1.5">
                      <div className="flex items-center justify-between font-semibold text-slate-800">
                        <span className="flex items-center gap-2">
                          {comment.author.avatar_url && (
                            <img src={comment.author.avatar_url} alt="" className="h-4 w-4 rounded-full" />
                          )}
                          {comment.author.login}
                        </span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          {new Date(comment.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">
                        {comment.body}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function IssueDetailDrawer({
  issue,
  onClose,
  onToggleSave,
}: IssueDetailDrawerProps) {
  if (!issue) return null;
  return (
    <IssueDetailDrawerContent
      issue={issue}
      onClose={onClose}
      onToggleSave={onToggleSave}
    />
  );
}
