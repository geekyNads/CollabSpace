import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { GitPullRequest, ListChecks, Network, Radio, UsersRound } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { getConnectedGithubRepositories } from "../api/githubPlatform";
import { PageHeader, StatePill } from "../components/github/GithubPageParts";
import { panel, secondaryButton } from "../components/github/githubPageStyles";

const section = { title: "Repository overview & architecture map", description: "Open one repository view for its summary, modules, verified imports, source links, contributor context, and bounded code export.", icon: Network };

export default function CodebaseGuidePage() {
  const SectionIcon = section.icon;
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const repositories = useQuery({ queryKey: ["github-repositories", workspaceId], queryFn: () => getConnectedGithubRepositories(workspaceId), enabled: Boolean(workspaceId) });
  return <div className="mx-auto max-w-7xl space-y-6 pb-8">
    <PageHeader eyebrow="Codebase guide" title="Explore a repository and find your next task" detail="Architecture, contributor context, and repository work in one place." />
    <section className="grid gap-3"><article className={`${panel} flex items-center gap-4`}><span className="inline-flex shrink-0 rounded-xl bg-orange-50 p-3 text-orange-800"><SectionIcon size={20}/></span><div><h2 className="text-sm font-semibold text-slate-900">{section.title}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{section.description}</p></div></article></section>
    <section className={panel}><div className="flex items-center justify-between gap-4"><div><h2 className="font-semibold text-slate-900">Your repositories</h2><p className="mt-1 text-xs text-slate-500">Choose a repository to open its overview and architecture map.</p></div><Link className={secondaryButton} to="/repositories">Manage repositories</Link></div>
      {repositories.isLoading ? <p className="py-8 text-center text-sm text-slate-500">Loading repositories…</p> : repositories.isError ? <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{repositories.error instanceof Error ? repositories.error.message : "Repositories could not be loaded."}</p> : repositories.data?.length ? <div className="mt-4 grid gap-3 md:grid-cols-2">{repositories.data.map((repo) => <article key={repo.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><Link className="font-semibold text-slate-900 hover:text-orange-800" to={`/repositories/${repo.id}/architecture`}>{repo.full_name}</Link><p className="mt-1 text-xs text-slate-500">{repo.description || "No repository description"}</p></div><StatePill value={repo.role}/></div><div className="mt-4 flex flex-wrap gap-2"><Link className={secondaryButton} to={`/repositories/${repo.id}/architecture`}><Network size={14}/>Architecture map</Link><Link className={secondaryButton} to={`/tasks?repository=${repo.id}`}><ListChecks size={14}/>Tasks</Link><Link className={secondaryButton} to={`/pull-requests?repository=${repo.id}`}><GitPullRequest size={14}/>PRs</Link><Link className={secondaryButton} to={`/contributors?repository=${repo.id}`}><UsersRound size={14}/>Contributors</Link><Link className={secondaryButton} to={`/activity?repository=${repo.id}`}><Radio size={14}/>Activity</Link></div><div className="mt-3 flex gap-3 border-t border-slate-100 pt-3 text-xs"><a className="font-semibold text-slate-600 hover:text-orange-800" href={`${repo.html_url}/blob/HEAD/README.md`} target="_blank" rel="noreferrer">README</a><a className="font-semibold text-slate-600 hover:text-orange-800" href={`${repo.html_url}/blob/HEAD/CONTRIBUTING.md`} target="_blank" rel="noreferrer">Contribution guide</a></div><p className="mt-2 text-[10px] text-slate-400">Start here: read the project guide, open tasks, then inspect suggested code areas from a task.</p></article>)}</div> : <div className="mt-4 rounded-xl bg-slate-50 p-8 text-center"><p className="text-sm font-semibold text-slate-800">No connected repositories yet</p><p className="mt-1 text-xs text-slate-500">Connect a repository you maintain or join a contributor space to get started.</p><Link className="mt-4 inline-flex text-sm font-semibold text-orange-800" to="/repositories">Open repositories</Link></div>}
    </section>
  </div>;
}
