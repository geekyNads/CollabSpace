import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Radio, Search } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { getConnectedGithubRepositories, getGithubActivity } from "../api/githubPlatform";
import { Actor, GithubEmpty, LiveStatus, PageHeader, StatePill } from "../components/github/GithubPageParts";
import { button, dateTime, panel } from "../components/github/githubPageStyles";

import { useGithubFeed } from "../hooks/useGithubFeed";
import { LoadMore } from "../components/github/GithubFeed";

const activityLabel = (eventType: string, action: string | null) =>
  `${eventType.replaceAll("_", " ")}${action ? ` · ${action.replaceAll("_", " ")}` : ""}`;

export default function GithubActivityPage() {
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const [repositoryId, setRepositoryId] = useState("");
  const [eventType, setEventType] = useState("all");
  const [actor, setActor] = useState("");
  const repositories = useQuery({
    queryKey: ["github-repositories", workspaceId],
    queryFn: () => getConnectedGithubRepositories(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const activity = useGithubFeed(
    "github-activity",
    workspaceId,
    { repositoryId, eventType },
    actor,
    (page, term) =>
      getGithubActivity(workspaceId, {
        repositoryId: repositoryId || undefined,
        eventType,
        actor: term || undefined,
        page,
      }),
  );
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <PageHeader
        eyebrow="Repository timeline"
        title="Activity"
        detail="Events from repositories you have joined."
        action={<LiveStatus />}
      />
      {!repositories.isLoading && !repositories.data?.length ? (
        <GithubEmpty
          title="Connect a repository to see activity"
          detail="GitHub webhook and sync events will appear here for connected repositories."
          action={
            <Link className={button} to="/repositories">
              Connect repository
            </Link>
          }
        />
      ) : (
        <section className={panel}>
          <div className="mb-5 grid gap-3 md:grid-cols-3">
            <select
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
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
            <select
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
              value={eventType}
              onChange={(event) => setEventType(event.target.value)}
            >
              <option value="all">All events</option>
              <option value="issues">Tasks</option>
              <option value="pull_request">Pull requests</option>
              <option value="pull_request_review">Reviews</option>
              <option value="issue_comment">Comments</option>
              <option value="push">Pushes</option>
              <option value="check_run">Checks</option>
              <option value="workflow_run">Workflows</option>
              <option value="deployment_status">Deployments</option>
            </select>
            <label className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
              <input
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-orange-400"
                value={actor}
                onChange={(event) => setActor(event.target.value)}
                placeholder="Filter by contributor"
              />
            </label>
          </div>
          {activity.isLoading ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading repository activity…</p>
          ) : activity.isError ? (
            <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
              Couldn’t load activity. Try refreshing.
            </p>
          ) : activity.data?.items.length ? (
            <div className="divide-y divide-slate-100">
              {activity.data.items.map((event) => (
                <article key={event.id} className="flex gap-3 py-4 first:pt-0">
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-800">
                    <Radio size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-800">{event.title}</p>
                      <StatePill value={activityLabel(event.event_type, event.action)} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {event.repositories.full_name} · {dateTime(event.occurred_at)}
                    </p>
                    <div className="mt-2">
                      <Actor
                        login={event.actor?.login ?? event.actor_login}
                        avatarUrl={event.actor?.avatar_url ?? event.actor_avatar_url}
                        profileUrl={event.actor?.profile_url}
                        compact
                      />
                    </div>
                    {event.body && (
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{event.body}</p>
                    )}
                  </div>
                  {event.html_url && (
                    <a
                      href={event.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-slate-400 hover:text-orange-800"
                      aria-label="Open GitHub item"
                    >
                      <ExternalLink size={16} />
                    </a>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <GithubEmpty
              title="No activity matches these filters"
              detail="Change a filter or wait for GitHub to send a new event."
            />
          )}
        </section>
      )}
      {repositories.data?.length ? <LoadMore query={activity} filtering={activity.filtering} /> : null}
    </div>
  );
}
