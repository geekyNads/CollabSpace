import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Tag,
  Sparkles,
  RotateCcw,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { useAuth } from "../hooks/useAuth";
import { applyPlan, loadPlan, savePlan, type ProjectPlan } from "../lib/projectPlan";
import { ProjectPlanPanel } from "../components/github/ProjectPlanPanel";
import {
  createGithubTask,
  getConnectedGithubRepositories,
  getGithubTasks,
  resolveGithubTask,
} from "../api/githubPlatform";
import {
  getDiscoveryIssues,
  saveIssue,
  unsaveIssue,
  sendIssueFeedback,
  type DiscoveryIssue,
  type DiscoveryTab,
  type SearchIssuesParams,
} from "../api/githubDiscovery";
import { Actor, GithubEmpty, LiveStatus, StatePill } from "../components/github/GithubPageParts";
import { button, dateTime, field, panel, secondaryButton } from "../components/github/githubPageStyles";
import { IssueCard } from "../components/github/IssueCard";
import { IssueDetailDrawer } from "../components/github/IssueDetailDrawer";
import { ContributorProfileModal } from "../components/github/ContributorProfileModal";
import { IssueFiltersBar } from "../components/github/IssueFiltersBar";
import {
  DEFAULT_ISSUE_FILTERS,
  ISSUE_FILTER_PARAM_KEYS,
  parseIssueFilterParams,
  serializeIssueFilterParams,
} from "../lib/issueFilterParams";

export default function GithubTasksPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const queryClient = useQueryClient();
  const userId = useAuth().user?.id ?? "";
  const [plan, setPlan] = useState(() => loadPlan(userId));

  // Navigation & View State, initialised from the URL so a refresh or a
  // shared link restores the same discovery view.
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialFilters] = useState(() => parseIssueFilterParams(searchParams));
  const [currentTab, setCurrentTab] = useState<DiscoveryTab>(initialFilters.tab);
  const [selectedIssue, setSelectedIssue] = useState<DiscoveryIssue | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [notice, setNotice] = useState("");

  // Discovery Filters State
  const [discoveryFilters, setDiscoveryFilters] = useState<SearchIssuesParams>(initialFilters.filters);

  // Keep the URL in sync with the tab/filters (tab change, filter change,
  // pagination, and reset all flow through here). Replace rather than push
  // so typing in search does not spam history, and preserve any unrelated
  // query params already in the URL.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    for (const key of ISSUE_FILTER_PARAM_KEYS) next.delete(key);
    for (const [key, value] of serializeIssueFilterParams(currentTab, discoveryFilters)) {
      next.set(key, value);
    }
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [currentTab, discoveryFilters, searchParams, setSearchParams]);

  // Workspace-Specific Tasks State (Existing feature preservation)
  const [repositoryId, setRepositoryId] = useState("");
  const [wsState, setWsState] = useState("open");
  const [wsSearch, setWsSearch] = useState("");
  const [wsDiscovery, setWsDiscovery] = useState("all");
  const [isCreating, setIsCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labels, setLabels] = useState("");

  // Connected Repositories Query
  const repositories = useQuery({
    queryKey: ["github-repositories", workspaceId],
    queryFn: () => getConnectedGithubRepositories(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const canCreate =
    repositories.data?.some((repo) => repo.role === "MAINTAINER" || repo.can_create_issues) ?? false;
  const canManageRepository = (id: string) =>
    repositories.data?.some(
      (repo) => repo.id === id && (repo.role === "MAINTAINER" || repo.can_manage_settings)
    ) ?? false;

  // Workspace Tasks Query (for workspace-tasks tab)
  const discoveryLabel: Record<string, string> = {
    "good-first": "good first issue",
    "beginner-friendly": "beginner-friendly",
    "help-wanted": "help wanted",
    bug: "bug",
    feature: "feature request",
    documentation: "documentation",
  };
  const workspaceTasks = useQuery({
    queryKey: ["github-tasks", workspaceId, repositoryId, wsState, wsSearch, wsDiscovery],
    queryFn: () =>
      getGithubTasks(workspaceId, {
        repositoryId: repositoryId || undefined,
        state: wsState,
        search: wsSearch || undefined,
        ...(discoveryLabel[wsDiscovery] ? { label: discoveryLabel[wsDiscovery] } : {}),
        ...(wsDiscovery === "unassigned" ? { unassigned: true } : {}),
        ...(wsDiscovery === "recent" ? { sort: "recent" as const } : {}),
      }),
    enabled: Boolean(workspaceId && currentTab === "workspace-tasks"),
  });

  // Discovery Issues Query (for GitHub-wide issue discovery tabs)
  const discoveryQuery = useQuery({
    queryKey: ["github-discovery-issues", currentTab, discoveryFilters],
    queryFn: () => getDiscoveryIssues({ ...discoveryFilters, tab: currentTab }),
    enabled: currentTab !== "workspace-tasks",
    staleTime: 45_000,
  });

  // Saved Issues Count Query (for badge count)
  const savedIssuesCountQuery = useQuery({
    queryKey: ["github-discovery-issues", "saved", { tab: "saved", page: 1, limit: 1 }],
    queryFn: () => getDiscoveryIssues({ tab: "saved", page: 1, limit: 1 }),
    staleTime: 60_000,
  });

  // Mutations
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["github-tasks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] }),
    ]);
  };

  const createTaskMutation = useMutation({
    mutationFn: () =>
      createGithubTask(workspaceId, {
        repositoryId,
        title,
        body: body || undefined,
        labels: labels.split(",").map((v) => v.trim()).filter(Boolean),
      }),
    onSuccess: async (task) => {
      setNotice(`Task #${task.number} created on GitHub.`);
      setTitle("");
      setBody("");
      setLabels("");
      setIsCreating(false);
      await refresh();
    },
    onError: (error: Error) => setNotice(error.message),
  });

  const resolveTaskMutation = useMutation({
    mutationFn: (taskId: string) => resolveGithubTask(workspaceId, taskId),
    onSuccess: async (task) => {
      setNotice(`Task #${task.number} was closed on GitHub.`);
      await refresh();
    },
    onError: (error: Error) => setNotice(error.message),
  });

  const toggleSaveMutation = useMutation({
    mutationFn: async (issue: DiscoveryIssue) => {
      const issueKey = `${issue.repository_full_name}#${issue.number}`;
      if (issue.isSaved) {
        await unsaveIssue(issueKey);
      } else {
        await saveIssue({
          issue_key: issueKey,
          repository_owner: issue.repository_owner,
          repository_name: issue.repository_name,
          repository_full_name: issue.repository_full_name,
          number: issue.number,
          title: issue.title,
          body_snippet: issue.body ? issue.body.slice(0, 500) : undefined,
          html_url: issue.html_url,
          state: issue.state,
          language: issue.language || undefined,
          labels: issue.labels.map((l) => ({
            name: l.name,
            color: l.color ?? undefined,
            description: l.description ?? undefined,
          })),
          author_login: issue.user?.login || undefined,
          author_avatar_url: issue.user?.avatar_url || undefined,
          comments_count: issue.comments,
          reactions_count: issue.reactions?.total_count || 0,
          is_assigned: !issue.isUnassigned,
          match_reason: issue.whyItMatches,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] });
    },
    onError: (error: Error) => setNotice(error.message),
  });

  const hideIssueMutation = useMutation({
    mutationFn: async (issue: DiscoveryIssue) => {
      const issueKey = `${issue.repository_full_name}#${issue.number}`;
      await sendIssueFeedback({
        issue_key: issueKey,
        feedback_type: "NOT_RELEVANT",
        reason: "User marked not relevant",
      });
    },
    onSuccess: () => {
      setNotice("Issue hidden from your discovery feed.");
      queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] });
    },
  });

  const handlePlanChange = (next: ProjectPlan) => {
    setPlan(next);
    if (!savePlan(userId, next)) setNotice("Your browser blocked saving the plan, so it will be lost when you leave this page.");
  };

  const programFiltered = Boolean(discoveryFilters.program && discoveryFilters.program !== "all");

  const handleTabChange = (tab: DiscoveryTab) => {
    setCurrentTab(tab);
    setDiscoveryFilters((prev) => ({ ...prev, tab, page: 1 }));
  };

  const handleFilterChange = (updates: Partial<SearchIssuesParams>) => {
    setDiscoveryFilters((prev) => ({ ...prev, ...updates }));
  };

  const handleResetFilters = () => {
    // Back to defaults (keeping the current tab); the URL sync above then
    // clears the filter params.
    setDiscoveryFilters({ ...DEFAULT_ISSUE_FILTERS, tab: currentTab });
  };

  return (
    <div className="gc-discovery-page space-y-6 pb-12">
      <div className="gc-issue-actions">
        {currentTab === "workspace-tasks" && <LiveStatus />}
        <button type="button" onClick={() => setIsProfileModalOpen(true)}>
          <Sparkles size={14} />
          <span>Edit contributor profile</span>
        </button>
        {currentTab === "workspace-tasks" && canCreate && repositories.data?.length ? (
          <button type="button" className={button} onClick={() => setIsCreating((value) => !value)}>
            <Plus size={16} />
            {isCreating ? "Close form" : "New task"}
          </button>
        ) : null}
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-2xl border border-orange-200 bg-orange-50/80 px-4 py-3 text-xs text-orange-900 font-medium animate-in fade-in"
        >
          <span>{notice}</span>
          <button
            onClick={() => setNotice("")}
            className="text-orange-800 hover:text-orange-900 font-bold ml-2"
          >
            ×
          </button>
        </div>
      )}

      {/* Issue Filters Bar & Tabs */}
      <IssueFiltersBar
        currentTab={currentTab}
        onSelectTab={handleTabChange}
        filters={discoveryFilters}
        onChangeFilters={handleFilterChange}
        onResetFilters={handleResetFilters}
        savedCount={savedIssuesCountQuery.data?.total}
      />

      {currentTab !== "workspace-tasks" && <ProjectPlanPanel plan={plan} sort={discoveryFilters.sort} onChange={handlePlanChange} />}

      {/* Content Section: Workspace Tasks vs GitHub Discovery */}
      {currentTab === "workspace-tasks" ? (
        // Existing Workspace Tasks Interface (Preserved 100%)
        <div className="space-y-6">
          {!repositories.isLoading && !repositories.data?.length ? (
            <GithubEmpty
              title="Connect a repository to see tasks"
              detail="Once a repository syncs, its GitHub issues become tasks here."
              action={<Link className={button} to="/repositories">Connect repository</Link>}
            />
          ) : (
            <>
              {isCreating && (
                <section className={panel}>
                  <form
                    className="grid gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (repositoryId && title.trim()) createTaskMutation.mutate();
                    }}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <label className="flex-1 text-xs font-semibold text-slate-500">
                        Repository
                        <select
                          className={`${field} mt-1.5`}
                          value={repositoryId}
                          onChange={(event) => setRepositoryId(event.target.value)}
                          required
                        >
                          <option value="">Select a repository</option>
                          {repositories.data?.map((repo) => (
                            <option key={repo.id} value={repo.id}>
                              {repo.full_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex-[2] text-xs font-semibold text-slate-500">
                        Task title
                        <input
                          className={`${field} mt-1.5`}
                          value={title}
                          onChange={(event) => setTitle(event.target.value)}
                          maxLength={256}
                          required
                          placeholder="Describe the work clearly"
                        />
                      </label>
                    </div>

                    <label className="text-xs font-semibold text-slate-500">
                      Description
                      <textarea
                        className={`${field} mt-1.5 min-h-28 resize-y`}
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        maxLength={65_536}
                        placeholder="Optional context for contributors"
                      />
                    </label>

                    <label className="text-xs font-semibold text-slate-500">
                      Labels <span className="font-normal text-slate-400">comma separated</span>
                      <input
                        className={`${field} mt-1.5`}
                        value={labels}
                        onChange={(event) => setLabels(event.target.value)}
                        placeholder="good first issue, documentation"
                      />
                    </label>

                    <div>
                      <button
                        className={button}
                        disabled={createTaskMutation.isPending || !repositoryId || !title.trim()}
                      >
                        {createTaskMutation.isPending ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <Plus size={16} />
                        )}
                        Create GitHub task
                      </button>
                    </div>
                  </form>
                </section>
              )}

              <section className={panel}>
                <div className="mb-4 grid gap-3 lg:grid-cols-4">
                  <label className="relative">
                    <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                    <input
                      className={`${field} pl-9`}
                      value={wsSearch}
                      onChange={(event) => setWsSearch(event.target.value)}
                      placeholder="Search tasks"
                    />
                  </label>

                  <select
                    className={field}
                    value={wsState}
                    onChange={(event) => setWsState(event.target.value)}
                  >
                    <option value="open">Open tasks</option>
                    <option value="closed">Closed tasks</option>
                    <option value="all">All tasks</option>
                  </select>

                  <select
                    className={field}
                    value={wsDiscovery}
                    onChange={(event) => setWsDiscovery(event.target.value)}
                  >
                    <option value="all">All work</option>
                    <option value="good-first">Good first tasks</option>
                    <option value="beginner-friendly">Beginner-friendly</option>
                    <option value="help-wanted">Help wanted</option>
                    <option value="bug">Bugs</option>
                    <option value="feature">Feature requests</option>
                    <option value="documentation">Documentation</option>
                    <option value="unassigned">Unassigned</option>
                    <option value="recent">Recently opened</option>
                  </select>

                  <select
                    className={field}
                    value={repositoryId}
                    onChange={(event) => setRepositoryId(event.target.value)}
                  >
                    <option value="">All repositories</option>
                    {repositories.data?.map((repo) => (
                      <option key={repo.id} value={repo.id}>
                        {repo.full_name}
                      </option>
                    ))}
                  </select>
                </div>

                {workspaceTasks.isLoading ? (
                  <p className="py-10 text-center text-sm text-slate-500">Loading GitHub tasks…</p>
                ) : workspaceTasks.isError ? (
                  <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
                    Couldn’t load tasks. Try syncing the repository again.
                  </p>
                ) : workspaceTasks.data?.items.length ? (
                  <div className="divide-y divide-slate-100">
                    {workspaceTasks.data.items.map((task) => (
                      <article
                        key={task.id}
                        className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatePill value={task.state} />
                            <Link
                              to={`/tasks/${task.id}`}
                              className="font-semibold text-slate-800 hover:text-orange-800"
                            >
                              #{task.number} {task.title}
                            </Link>
                            <a
                              href={task.html_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-400 hover:text-orange-800"
                              aria-label={`Open task #${task.number} on GitHub`}
                            >
                              <ExternalLink size={13} />
                            </a>
                          </div>

                          <p className="mt-1 text-xs text-slate-500">
                            {task.repositories.full_name} · updated {dateTime(task.updated_at)}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {task.labels.map((label) => (
                              <span
                                key={label.name}
                                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600"
                              >
                                <Tag size={10} />
                                {label.name}
                              </span>
                            ))}
                          </div>

                          <div className="mt-3">
                            <Actor
                              login={task.author?.login ?? task.author_login}
                              avatarUrl={task.author?.avatar_url ?? task.author_avatar_url}
                              profileUrl={task.author?.profile_url ?? task.author_profile_url}
                              compact
                            />
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {task.state === "open" && canManageRepository(task.repositories.id) && (
                            <button
                              className={secondaryButton}
                              onClick={() => {
                                if (window.confirm(`Close task #${task.number} on GitHub?`)) {
                                  resolveTaskMutation.mutate(task.id);
                                }
                              }}
                              disabled={resolveTaskMutation.isPending}
                            >
                              <CheckCircle2 size={14} />
                              Resolve
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <GithubEmpty
                    title="No tasks match these filters"
                    detail="Create a task on a connected repository, or change the repository and state filters."
                  />
                )}
              </section>
            </>
          )}
        </div>
      ) : (
        // GitHub-Wide Issue Discovery Feed
        <div className="space-y-6">
          {discoveryQuery.isLoading ? (
            // Loading Skeletons
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 animate-pulse"
                >
                  <div className="flex justify-between items-center">
                    <div className="h-4 w-32 bg-slate-100 rounded" />
                    <div className="h-4 w-20 bg-slate-100 rounded-full" />
                  </div>
                  <div className="h-5 w-4/5 bg-slate-100 rounded" />
                  <div className="h-16 w-full bg-orange-50/50 rounded-xl" />
                  <div className="flex gap-2">
                    <div className="h-4 w-16 bg-slate-100 rounded" />
                    <div className="h-4 w-16 bg-slate-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : discoveryQuery.isError ? (
            // Error State
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
              <AlertTriangle size={28} className="mx-auto text-rose-600 mb-2" />
              <h3 className="font-bold text-base text-rose-900 mb-1">
                Could not load GitHub issues
              </h3>
              <p className="text-xs text-rose-700 max-w-md mx-auto mb-4">
                {discoveryQuery.error?.message || "GitHub API rate limit may be reached or connection failed."}
              </p>
              <button
                onClick={() => discoveryQuery.refetch()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 shadow-xs"
              >
                <RotateCcw size={13} />
                Try again
              </button>
            </div>
          ) : discoveryQuery.data?.items.length ? (
            // Issues Grid
            <>
              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span>
                  Showing {discoveryQuery.data.items.length} of {discoveryQuery.data.total} issues across GitHub
                </span>
                {discoveryQuery.data.rateLimitRemaining !== null && (
                  <span className="text-[11px] text-slate-400">
                    GitHub search quota: {discoveryQuery.data.rateLimitRemaining} requests remaining
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {applyPlan(discoveryQuery.data.items, plan, discoveryFilters.sort).map(({ issue, planMatch }) => (
                  <IssueCard
                    key={`${issue.repository_full_name}#${issue.number}`}
                    issue={issue}
                    planMatch={planMatch}
                    onSelect={(i) => setSelectedIssue(i)}
                    onToggleSave={(i) => toggleSaveMutation.mutate(i)}
                    onHide={(i) => hideIssueMutation.mutate(i)}
                    isSaving={toggleSaveMutation.isPending}
                  />
                ))}
              </div>

              {/* Pagination Controls */}
              <div className="flex items-center justify-between border-t border-slate-100 pt-4 px-1">
                <button
                  onClick={() =>
                    setDiscoveryFilters((prev) => ({
                      ...prev,
                      page: Math.max(1, (prev.page || 1) - 1),
                    }))
                  }
                  disabled={(discoveryFilters.page || 1) <= 1}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors shadow-2xs"
                >
                  <ChevronLeft size={14} />
                  Previous
                </button>

                <span className="text-xs text-slate-500 font-medium">
                  Page {discoveryFilters.page || 1}
                </span>

                <button
                  onClick={() =>
                    setDiscoveryFilters((prev) => ({
                      ...prev,
                      page: (prev.page || 1) + 1,
                    }))
                  }
                  disabled={
                    discoveryQuery.data.items.length < (discoveryFilters.limit || 20) ||
                    (discoveryFilters.page || 1) * (discoveryFilters.limit || 20) >= discoveryQuery.data.total
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors shadow-2xs"
                >
                  Next
                  <ChevronRight size={14} />
                </button>
              </div>
            </>
          ) : (
            // Empty State
            <GithubEmpty
              title={
                programFiltered
                  ? "No issues match this program filter"
                  : currentTab === "saved"
                  ? "No saved issues yet"
                  : currentTab === "my-repositories"
                  ? "No issues in your repositories"
                  : currentTab === "assigned-to-me"
                  ? "No issues assigned to you"
                  : "No issues match these discovery criteria"
              }
              detail={
                programFiltered
                  ? "Programs come only from an issue's gsoc or swoc label. Try another program or fewer filters."
                  : currentTab === "saved"
                  ? "Click the 'Save' button on any issue across the discovery tabs to bookmark it here."
                  : currentTab === "for-you"
                  ? "Try updating your AI Contributor Profile to broaden the technologies or difficulty level."
                  : "Try clearing filters or searching with different keywords."
              }
              action={
                currentTab === "for-you" && !programFiltered ? (
                  <button
                    onClick={() => setIsProfileModalOpen(true)}
                    className={button}
                  >
                    <Sparkles size={15} />
                    Edit Contributor Profile
                  </button>
                ) : (
                  <button
                    onClick={handleResetFilters}
                    className={secondaryButton}
                  >
                    Reset filters
                  </button>
                )
              }
            />
          )}
        </div>
      )}

      {/* Slide-Over Issue Detail Drawer */}
      <IssueDetailDrawer
        issue={selectedIssue}
        onClose={() => setSelectedIssue(null)}
        onToggleSave={(i) => toggleSaveMutation.mutate(i)}
      />

      {/* Contributor Profile & AI Personalization Modal */}
      <ContributorProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />
    </div>
  );
}
