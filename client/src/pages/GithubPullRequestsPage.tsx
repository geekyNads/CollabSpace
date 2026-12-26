import MergePullRequest from "../components/github/MergePullRequest";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Search } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { getConnectedGithubRepositories, getGithubPullRequests } from "../api/githubPlatform";
import { Actor, GithubEmpty, PageHeader, StatePill } from "../components/github/GithubPageParts";
import { button, dateTime, field, panel } from "../components/github/githubPageStyles";

import { useGithubFeed } from "../hooks/useGithubFeed";
import { LoadMore } from "../components/github/GithubFeed";

export default function GithubPullRequestsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const [repositoryId, setRepositoryId] = useState("");
  const [state, setState] = useState("open");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const repositories = useQuery({
    queryKey: ["github-repositories", workspaceId],
    queryFn: () => getConnectedGithubRepositories(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const canMergeRepository = (id: string) =>
    repositories.data?.some(
      (repository) => repository.id === id && (repository.role === "MAINTAINER" || repository.can_manage_settings),
    ) ?? false;
  const pulls = useGithubFeed("github-pull-requests", workspaceId, { repositoryId, state }, search, (page, term) =>
    getGithubPullRequests(workspaceId, {
      repositoryId: repositoryId || undefined,
      state,
      search: term || undefined,
      page,
    }),
  );
  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-8">
      <PageHeader
        eyebrow="GitHub work"
        title="Pull requests"
        detail="Review actual pull request state, checks, and merge readiness from GitHub."
      />
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800"
        >
          {notice}
        </div>
      )}
      {!repositories.isLoading && !repositories.data?.length ? (
        <GithubEmpty
          title="Connect a repository to see pull requests"
          detail="Once a repository syncs, its GitHub pull requests and contributor activity appear here."
          action={
            <Link className={button} to="/repositories">
              Connect repository
            </Link>
          }
        />
      ) : (
        <section className={panel}>
          <div className="mb-4 grid gap-3 lg:grid-cols-[1fr_180px_1fr]">
            <label className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
              <input
                className={`${field} pl-9`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search pull requests"
              />
            </label>
            <select className={field} value={state} onChange={(event) => setState(event.target.value)}>
              <option value="open">Open</option>
              <option value="merged">Merged</option>
              <option value="draft">Draft</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </select>
            <select
              className={field}
              value={repositoryId}
              onChange={(event) => setRepositoryId(event.target.value)}
            >
              <option value="">All repositories</option>
              {repositories.data?.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.full_name}
                </option>
              ))}
            </select>
          </div>
          {pulls.isLoading ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading pull requests…</p>
          ) : pulls.isError ? (
            <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
              Couldn’t load pull requests. Sync the repository and try again.
            </p>
          ) : pulls.data?.items.length ? (
            <div className="divide-y divide-slate-100">
              {pulls.data.items.map((pull) => (
                <article
                  key={pull.id}
                  className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatePill value={pull.merge_status} />
                      <a
                        href={pull.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-slate-800 hover:text-violet-700"
                      >
                        #{pull.number} {pull.title}
                      </a>
                      <ExternalLink size={13} className="text-slate-400" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {pull.repositories.full_name} · {pull.head_branch} → {pull.base_branch} · updated{" "}
                      {dateTime(pull.updated_at)}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <Actor
                        login={pull.author?.login ?? pull.author_login}
                        avatarUrl={pull.author?.avatar_url ?? pull.author_avatar_url}
                        profileUrl={pull.author?.profile_url ?? pull.author_profile_url}
                        compact
                      />
                      <span className="text-xs text-slate-400">
                        {pull.commits_count} commits · +{pull.additions} / −{pull.deletions}
                      </span>
                      {pull.review_status !== "NONE" && <StatePill value={pull.review_status} />}
                    </div>
                  </div>
                  {canMergeRepository(pull.repositories.id) &&
                    pull.state === "open" &&
                    !pull.is_draft &&
                    !pull.is_merged && (
                      <MergePullRequest workspaceId={workspaceId} pull={pull} onMerged={setNotice} />
                    )}
                </article>
              ))}
            </div>
          ) : (
            <GithubEmpty
              title="No pull requests match these filters"
              detail="Sync a connected repository or change your search and state filters."
            />
          )}
        </section>
      )}
      {repositories.data?.length ? <LoadMore query={pulls} filtering={pulls.filtering} /> : null}
    </div>
  );
}
