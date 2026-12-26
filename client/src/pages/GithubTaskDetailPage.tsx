import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ExternalLink, GitPullRequest, Hand, Loader2, MessageSquare, Send, Tag, X } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext";
import { createGithubTaskComment, decideGithubTaskClaim, getConnectedGithubRepositories, getGithubTaskClaims, getGithubTaskDetail, requestGithubTaskClaim, resolveGithubTask } from "../api/githubPlatform";
import { useAuth } from "../hooks/useAuth";
import { Actor, PageHeader, StatePill } from "../components/github/GithubPageParts";
import { button, dateTime, field, panel, secondaryButton } from "../components/github/githubPageStyles";

export default function GithubTaskDetailPage() {
  const { currentWorkspace } = useWorkspace();
  const { taskId = "" } = useParams();
  const workspaceId = currentWorkspace?.id ?? "";
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [comment, setComment] = useState("");
  const [claimMessage, setClaimMessage] = useState("");
  const [notice, setNotice] = useState("");
  const canComment = currentWorkspace?.role !== "VIEWER";
  const task = useQuery({ queryKey: ["github-task", workspaceId, taskId], queryFn: () => getGithubTaskDetail(workspaceId, taskId), enabled: Boolean(workspaceId && taskId) });
  const repositories = useQuery({ queryKey: ["github-repositories", workspaceId], queryFn: () => getConnectedGithubRepositories(workspaceId), enabled: Boolean(workspaceId) });
  const claims = useQuery({ queryKey: ["github-task-claims", workspaceId, taskId], queryFn: () => getGithubTaskClaims(workspaceId, taskId), enabled: Boolean(workspaceId && taskId) });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["github-task", workspaceId, taskId] }),
      queryClient.invalidateQueries({ queryKey: ["github-tasks", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["github-overview", workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ["github-task-claims", workspaceId, taskId] }),
    ]);
  };
  const addComment = useMutation({
    mutationFn: () => createGithubTaskComment(workspaceId, taskId, comment),
    onSuccess: async () => { setComment(""); setNotice("Comment posted to GitHub."); await refresh(); },
    onError: (error: Error) => setNotice(error.message),
  });
  const resolve = useMutation({
    mutationFn: () => resolveGithubTask(workspaceId, taskId),
    onSuccess: async (result) => { setNotice(`Task #${result.number} was closed on GitHub.`); await refresh(); },
    onError: (error: Error) => setNotice(error.message),
  });
  const requestClaim = useMutation({ mutationFn: () => requestGithubTaskClaim(workspaceId, taskId, claimMessage || undefined), onSuccess: async () => { setClaimMessage(""); setNotice("Your request was sent to the maintainer."); await refresh(); }, onError: (error: Error) => setNotice(error.message) });
  const decideClaim = useMutation({ mutationFn: ({ claimId, decision }: { claimId: string; decision: "APPROVE" | "DECLINE" }) => decideGithubTaskClaim(workspaceId, taskId, claimId, decision), onSuccess: async () => { setNotice("Contributor request updated."); await refresh(); }, onError: (error: Error) => setNotice(error.message) });

  if (task.isLoading) return <div className="mx-auto max-w-5xl py-16 text-center text-sm text-slate-500">Loading task…</div>;
  if (task.isError || !task.data) return <div className="mx-auto max-w-5xl space-y-4 py-10"><Link className="inline-flex items-center gap-2 text-sm font-semibold text-orange-800 hover:text-orange-900" to="/tasks"><ArrowLeft size={16}/>Back to tasks</Link><div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">{task.error instanceof Error ? task.error.message : "This task could not be loaded."}</div></div>;
  const data = task.data;
  const membership = repositories.data?.find((repository) => repository.id === data.repositories.id);
  const canResolve = membership?.role === "MAINTAINER" || membership?.can_manage_settings === true;
  const approvedClaim = claims.data?.find((claim) => claim.status === "APPROVED");
  const pendingClaim = claims.data?.find((claim) => claim.status === "PENDING");
  const primaryPull = data.linkedPullRequests[0];

  return <div className="mx-auto max-w-5xl space-y-6 pb-8">
    <Link className="inline-flex items-center gap-2 text-sm font-semibold text-orange-800 hover:text-orange-900" to="/tasks"><ArrowLeft size={16}/>Back to tasks</Link>
    <PageHeader eyebrow={data.repositories.full_name} title={`#${data.number} ${data.title}`} detail={`Opened ${dateTime(data.created_at)} · updated ${dateTime(data.updated_at)}`} action={<div className="flex flex-wrap gap-2"><a className={secondaryButton} href={data.html_url} target="_blank" rel="noreferrer"><ExternalLink size={15}/>Open on GitHub</a>{data.state === "open" && canResolve ? <button className={button} onClick={() => { if (window.confirm(`Close task #${data.number} on GitHub?`)) resolve.mutate(); }} disabled={resolve.isPending}>{resolve.isPending ? <Loader2 size={15} className="animate-spin"/> : <CheckCircle2 size={15}/>}Resolve</button> : null}</div>} />
    {notice && <div role="status" className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800">{notice}</div>}
    <section className={`${panel} space-y-5`}><div className="flex flex-wrap items-center gap-2"><StatePill value={data.state}/>{data.labels.map((label) => <span key={label.name} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600"><Tag size={10}/>{label.name}</span>)}</div><div className="whitespace-pre-wrap text-sm leading-7 text-slate-700">{data.body || <span className="italic text-slate-400">No description.</span>}</div><div className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2"><div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Opened by</p><Actor login={data.author?.login ?? data.author_login} avatarUrl={data.author?.avatar_url ?? data.author_avatar_url} profileUrl={data.author?.profile_url ?? data.author_profile_url} /></div><div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Assigned to</p>{data.assignees.length ? <div className="flex flex-wrap gap-2">{data.assignees.map((assignee) => <Actor key={assignee.login} login={assignee.login} avatarUrl={assignee.avatarUrl} profileUrl={assignee.profileUrl} compact/>)}</div> : <p className="text-xs text-slate-400">Nobody assigned</p>}</div></div></section>
    <section className={panel}><div className="flex items-start gap-2"><GitPullRequest size={18} className="mt-0.5 text-orange-800"/><div><h2 className="font-semibold text-slate-900">Delivery path</h2><p className="mt-1 text-xs text-slate-500">Where this task is waiting right now.</p></div></div><div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Task</p><p className="mt-2 text-sm font-semibold text-slate-800">{data.state === "closed" ? "Closed" : "Ready to work"}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Contributor</p><p className="mt-2 text-sm font-semibold text-slate-800">{approvedClaim ? `Assigned to ${approvedClaim.requester.github_username ? `@${approvedClaim.requester.github_username}` : approvedClaim.requester.name}` : pendingClaim ? "Waiting for approval" : "Not assigned"}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Pull request</p>{primaryPull ? <a href={primaryPull.html_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-orange-800 hover:text-orange-900">#{primaryPull.number} {primaryPull.is_merged ? "merged" : primaryPull.is_draft ? "draft" : "open"}<ExternalLink size={12}/></a> : <p className="mt-2 text-sm font-semibold text-slate-500">No linked PR yet</p>}</div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Review</p><p className="mt-2 text-sm font-semibold text-slate-800">{primaryPull ? primaryPull.is_merged ? "Merged" : primaryPull.review_status.replaceAll("_", " ").toLowerCase() : "Waiting for PR"}</p></div></div><p className="mt-3 text-[11px] text-slate-400">A PR appears here after sync when its title or description uses a GitHub closing reference, for example <code>Fixes #{data.number}</code>.</p></section>
    {data.state === "open" ? (
      <section className={panel}>
        <div className="flex items-start gap-2"><Hand size={18} className="mt-0.5 text-orange-800"/><div><h2 className="font-semibold text-slate-900">Contribution</h2><p className="mt-1 text-xs text-slate-500">Request this task. A maintainer approves before GitHub assigns it.</p></div></div>
        {claims.isLoading ? <p className="mt-4 text-sm text-slate-500">Loading contribution requests…</p> : <div className="mt-4 space-y-3">{claims.data?.map((claim) => (
          <div key={claim.id} className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="text-sm font-semibold text-slate-700">{claim.requester.github_username ? `@${claim.requester.github_username}` : claim.requester.name} <StatePill value={claim.status}/></p>{claim.message && <p className="mt-1 text-xs text-slate-500">{claim.message}</p>}</div>
            {canResolve && claim.status === "PENDING" ? <div className="flex gap-2"><button className={secondaryButton} onClick={() => decideClaim.mutate({ claimId: claim.id, decision: "APPROVE" })} disabled={decideClaim.isPending}><CheckCircle2 size={14}/>Approve</button><button className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50" onClick={() => decideClaim.mutate({ claimId: claim.id, decision: "DECLINE" })} disabled={decideClaim.isPending}><X size={14}/>Decline</button></div> : null}
          </div>
        ))}</div>}
        {!claims.data?.some((claim) => claim.status === "PENDING" || claim.status === "APPROVED") && canComment ? <form className="mt-5 border-t border-slate-100 pt-5" onSubmit={(event) => { event.preventDefault(); requestClaim.mutate(); }}><label className="text-xs font-semibold text-slate-500">Why are you a good fit? <span className="font-normal text-slate-400">optional</span><textarea className={`${field} mt-1.5 min-h-20 resize-y`} value={claimMessage} onChange={(event) => setClaimMessage(event.target.value)} maxLength={2_000} placeholder="Share a short plan or relevant experience" /></label><button className={`${button} mt-3`} disabled={requestClaim.isPending}>{requestClaim.isPending ? <Loader2 size={15} className="animate-spin"/> : <Hand size={15}/>}Request to work on this task</button></form> : null}
        {claims.data?.some((claim) => claim.status === "PENDING" && claim.requester.id === user?.id) ? <p className="mt-4 text-xs text-amber-700">Your request is waiting for maintainer approval.</p> : null}
      </section>
    ) : null}
    <section className={panel}><div className="mb-5 flex items-center gap-2"><MessageSquare size={18} className="text-orange-800"/><div><h2 className="font-semibold text-slate-900">Comments</h2><p className="mt-0.5 text-xs text-slate-500">These comments are posted directly to GitHub.</p></div></div><div className="space-y-5">{data.comments.length ? data.comments.map((item) => <article key={item.id} className="flex gap-3"><div className="pt-0.5"><Actor login={item.author?.login ?? item.author_login} avatarUrl={item.author?.avatar_url ?? item.author_avatar_url} profileUrl={item.author?.profile_url} compact/></div><div className="min-w-0 flex-1 rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-400">{dateTime(item.created_at)}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.body}</p></div></article>) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No comments yet.</p>}</div>{canComment ? <form className="mt-6 border-t border-slate-100 pt-5" onSubmit={(event) => { event.preventDefault(); if (comment.trim()) addComment.mutate(); }}><label className="text-xs font-semibold text-slate-500">Add a GitHub comment<textarea className={`${field} mt-1.5 min-h-28 resize-y`} value={comment} onChange={(event) => setComment(event.target.value)} maxLength={65_536} placeholder="Share context, a question, or an update" /></label><div className="mt-3"><button className={button} disabled={!comment.trim() || addComment.isPending}>{addComment.isPending ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>}Post comment</button></div></form> : <p className="mt-6 border-t border-slate-100 pt-5 text-sm text-slate-500">Viewers can read comments but cannot post to GitHub.</p>}</section>
  </div>;
}
