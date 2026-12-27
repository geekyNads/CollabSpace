import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { getContributionProgress, type ContributionProgress } from "../../api/githubDiscovery";
import { useAuth } from "../../hooks/useAuth";
import { panel, secondaryButton } from "./githubPageStyles";

const NEXT_STEPS: Record<ContributionProgress["nextStep"], { title: string; detail: string }> = {
  CONNECT_GITHUB: { title: "Connect your GitHub account", detail: "Your assigned issues and pull requests appear here once GitHub is connected from the account menu." },
  NO_REPOSITORIES: { title: "No repositories to track yet", detail: "Progress is shown for connected repositories you have joined. You can still browse open issues." },
  REQUEST_ISSUE: { title: "Request an issue", detail: "Comment on an open issue to ask for it, then wait until a maintainer assigns it to you." },
  WAIT_FOR_ASSIGNMENT: { title: "Wait for assignment", detail: "Your request is with the maintainer. Start work only after the issue is assigned to you." },
  OPEN_PR: { title: "Work on your issue and open a pull request", detail: "Target the develop branch and add “Closes #” with the issue number to the description." },
  WAIT_FOR_REVIEW: { title: "Wait for review", detail: "Your pull request is open. Watch for comments and keep the branch up to date." },
  ADDRESS_REVIEW: { title: "Respond to the requested changes", detail: "Update your pull request and reply to the review before picking up more work." },
  LIMIT_REACHED: { title: "Finish an issue before requesting another", detail: "You have reached the limit for open assigned issues. Complete one, or ask a maintainer to unassign you." },
};

const STAGES: Record<ContributionProgress["items"][number]["stage"], { label: string; style: string }> = {
  REQUESTED: { label: "Requested", style: "bg-slate-100 text-slate-700" },
  ASSIGNED: { label: "Assigned", style: "bg-orange-50 text-orange-800" },
  PR_OPEN: { label: "PR open", style: "bg-blue-50 text-blue-700" },
  CHANGES_REQUESTED: { label: "Changes requested", style: "bg-rose-50 text-rose-700" },
  MERGED: { label: "Merged", style: "bg-emerald-50 text-emerald-700" },
  CLOSED: { label: "Closed", style: "bg-slate-100 text-slate-700" },
};

export function ContributionProgressView({ progress }: { progress: ContributionProgress }) {
  const step = NEXT_STEPS[progress.nextStep];
  const tracked = progress.nextStep !== "CONNECT_GITHUB" && progress.nextStep !== "NO_REPOSITORIES";
  const canBrowse = progress.nextStep === "REQUEST_ISSUE" || progress.nextStep === "NO_REPOSITORIES";
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-orange-800">Next step</p>
          <p className="mt-1 text-base font-bold text-slate-900">{step.title}</p>
          <p className="mt-1 max-w-xl text-sm leading-6 text-slate-600">{step.detail}</p>
          {canBrowse && <Link to="/issues" className={`${secondaryButton} mt-3`}>Browse issues</Link>}
        </div>
        {tracked && (
          <p className="shrink-0 text-sm text-slate-600">
            <strong className="text-2xl text-slate-900">{progress.assignedCount} of {progress.limit}</strong> assigned issues
          </p>
        )}
      </div>
      {progress.items.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
          {progress.items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 py-3 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <a href={item.htmlUrl} target="_blank" rel="noreferrer" className="break-words text-sm font-semibold text-slate-900 hover:text-orange-800">
                  {item.title}
                </a>
                <p className="mt-0.5 break-words text-xs text-slate-500">{item.repository} #{item.number}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {item.pullRequest && (
                  <a href={item.pullRequest.htmlUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-orange-800">
                    PR #{item.pullRequest.number} <ExternalLink size={12} aria-hidden="true" />
                  </a>
                )}
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STAGES[item.stage].style}`}>{STAGES[item.stage].label}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ContributionProgressPanel() {
  const { user } = useAuth();
  // Keyed by user so a different account never sees the previous one's cached issues.
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["github-contribution-progress", user?.id],
    queryFn: getContributionProgress,
  });

  return (
    <section aria-labelledby="contribution-progress" className={`${panel} mx-auto mb-6 max-w-4xl`}>
      <h2 id="contribution-progress" className="mb-4 text-lg font-bold text-slate-900">Contribution progress</h2>
      {data ? (
        <ContributionProgressView progress={data} />
      ) : error && !isFetching ? (
        <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
          <p>Couldn’t load your progress. {error.message}</p>
          <button type="button" onClick={() => void refetch()} className={`${secondaryButton} mt-3`}>Try again</button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 py-4 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your progress…
        </p>
      )}
    </section>
  );
}
