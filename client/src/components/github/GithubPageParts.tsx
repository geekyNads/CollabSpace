import type { ReactNode } from "react";
import { Code2, ExternalLink } from "lucide-react";
import { useWorkspace } from "../../context/WorkspaceContext";
import { panel } from "./githubPageStyles";

export function StatePill({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const tone = normalized.includes("merged") || normalized === "closed" || normalized === "ready" || normalized === "approved" ? "bg-emerald-50 text-emerald-700" : normalized.includes("draft") || normalized.includes("review") ? "bg-amber-50 text-amber-700" : normalized.includes("error") || normalized.includes("fail") || normalized.includes("changes") ? "bg-rose-50 text-rose-700" : "bg-orange-50 text-orange-800";
  return <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${tone}`}>{value.replaceAll("_", " ")}</span>;
}

export function Actor({ login, avatarUrl, profileUrl, compact = false }: { login?: string | null; avatarUrl?: string | null; profileUrl?: string | null; compact?: boolean }) {
  if (!login) return <span className="text-xs text-slate-400">Unknown contributor</span>;
  const label = <span className="truncate text-xs font-medium text-slate-600">{login}</span>;
  return <span className="inline-flex min-w-0 items-center gap-2">{avatarUrl ? <img className="h-6 w-6 rounded-full border border-slate-200 object-cover" src={avatarUrl} alt="" /> : <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500">{login.slice(0, 1).toUpperCase()}</span>}{profileUrl ? <a href={profileUrl} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 hover:text-orange-800">{label}{!compact && <ExternalLink size={11} />}</a> : label}</span>;
}

export function GithubEmpty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className={`${panel} flex min-h-64 flex-col items-center justify-center text-center`}><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><Code2 size={23} /></span><h2 className="mt-4 text-lg font-bold text-slate-900">{title}</h2><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{detail}</p>{action && <div className="mt-5">{action}</div>}</div>;
}

export function LiveStatus() {
  const { currentWorkspace, realtimeStatus } = useWorkspace();
  if (!currentWorkspace) return null;
  const live = realtimeStatus === "live";
  return <span role="status" title={live ? "New repository activity appears automatically" : "Reload the page to see new activity"} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500"><span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-amber-500"}`} />{live ? "Live" : realtimeStatus === "connecting" ? "Connecting…" : "Reconnecting…"}</span>;
}

export function PageHeader({ eyebrow, title, detail, action }: { eyebrow?: string; title: string; detail: string; action?: ReactNode }) {
  return <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div>{eyebrow && <p className="mb-2 text-xs font-bold uppercase tracking-[.16em] text-orange-800">{eyebrow}</p>}<h1 className="text-3xl font-bold tracking-tight text-slate-950">{title}</h1><p className="mt-1 text-sm text-slate-500">{detail}</p></div>{action}</header>;
}
