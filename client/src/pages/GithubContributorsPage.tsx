import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { getConnectedGithubRepositories, getGithubContributors } from "../api/githubPlatform";
import { GithubEmpty, PageHeader } from "../components/github/GithubPageParts";
import { button, dateTime, field, panel } from "../components/github/githubPageStyles";
import { CONTRIBUTOR_SORTS, selectContributors, type ContributorSort } from "../lib/contributors";

export default function GithubContributorsPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const [repositoryId, setRepositoryId] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ContributorSort>("active");
  const repositories = useQuery({ queryKey: ["github-repositories", workspaceId], queryFn: () => getConnectedGithubRepositories(workspaceId), enabled: Boolean(workspaceId) });
  const contributors = useQuery({ queryKey: ["github-contributors", workspaceId, repositoryId], queryFn: () => getGithubContributors(workspaceId, repositoryId || undefined), enabled: Boolean(workspaceId) });
  const visibleContributors = selectContributors(contributors.data ?? [], { search, sort, repositoryId });
  return <div className="mx-auto max-w-7xl space-y-6 pb-8">
    <PageHeader eyebrow="Open source community" title="Contributors" detail="GitHub contributors are shown here even when they do not have a CollabSpace account." />
    {!repositories.isLoading && !repositories.data?.length ? <GithubEmpty title="Join or connect a repository to see contributors" detail="A repository sync brings its GitHub contributors into this space." action={<Link className={button} to="/repositories">Open repositories</Link>} /> : <section className={panel}><div className="mb-5 space-y-4"><div><h2 className="font-semibold text-slate-900">Repository contributors</h2><p className="mt-1 text-xs text-slate-500">GitHub contributors remain visible even without a CollabSpace account.</p></div><div className="grid gap-3 md:grid-cols-3">
      <input type="search" aria-label="Search contributors" placeholder="Search by @handle or name" className={field} value={search} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label="Filter by repository" className={field} value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)}><option value="">All repositories</option>{repositories.data?.map((repository) => <option key={repository.id} value={repository.id}>{repository.full_name}</option>)}</select>
      <select aria-label="Sort contributors" className={field} value={sort} onChange={(event) => setSort(event.target.value as ContributorSort)}>{CONTRIBUTOR_SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    </div></div>{contributors.isLoading ? <p className="py-10 text-center text-sm text-slate-500">Loading contributors…</p> : contributors.isError ? <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Couldn’t load contributors. Sync the repository and try again.</p> : contributors.data?.length ? visibleContributors.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visibleContributors.map(({ contributor, totals }) => <Link key={contributor.id} to={`/contributors/${contributor.id}`} className="min-w-0 rounded-xl border border-slate-200 p-4 transition hover:-translate-y-0.5 hover:shadow-sm"><div className="flex items-center gap-3"><img className="h-10 w-10 shrink-0 rounded-full border border-slate-200 bg-slate-100" src={contributor.avatar_url ?? undefined} alt=""/><div className="min-w-0"><span className="flex min-w-0 items-center gap-1 font-semibold text-slate-800"><span className="truncate">@{contributor.login}</span><ExternalLink size={12} className="shrink-0"/></span><p className="truncate text-xs text-slate-500">{contributor.display_name || (contributor.user_id ? "CollabSpace member" : "GitHub contributor")}</p></div></div><div className="mt-4 grid grid-cols-2 gap-2 text-xs"><p className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">Contributions</span><span className="font-bold text-slate-800">{totals.contributions}</span></p><p className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">Tasks opened</span><span className="font-bold text-slate-800">{totals.issues}</span></p><p className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">Pull requests</span><span className="font-bold text-slate-800">{totals.prs}</span></p><p className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">Reviews</span><span className="font-bold text-slate-800">{totals.reviews}</span></p></div><p className="mt-3 text-[11px] text-slate-400">Active {dateTime(contributor.last_seen_at)}</p></Link>)}</div> : <p role="status" className="py-10 text-center text-sm text-slate-500">No contributors match “{search.trim()}”.</p> : <GithubEmpty title="No contributors have been imported yet" detail="Run a sync from Repositories to bring contributor data into this space." />}</section>}
  </div>;
}
