import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Code2, ListChecks, Loader2, Plus, RefreshCw, Sparkles, Target, X } from "lucide-react";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import ContributionProgressPanel from "../components/github/ContributionProgressPanel";
import {
  getContributorProfile,
  syncContributorProfile,
  updateContributorProfile,
} from "../api/githubDiscovery";
import { PixelPage } from "../components/layout/PixelPage";

const POPULAR_TECHS = [
  "TypeScript", "JavaScript", "React", "Node.js", "Python",
  "Go", "Rust", "Java", "Docker", "PostgreSQL", "GraphQL",
];

function ProfileEditor() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["github-contributor-profile"],
    queryFn: getContributorProfile,
  });

  const profile = data?.profile;
  const [draftTechs, setDraftTechs] = useState<string[] | null>(null);
  const [draftTopics, setDraftTopics] = useState<string[] | null>(null);
  const [draftLevel, setDraftLevel] = useState<"BEGINNER" | "INTERMEDIATE" | "ADVANCED" | null>(null);
  const [draftGoals, setDraftGoals] = useState<string[] | null>(null);
  const [newTech, setNewTech] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);

  const technologies = draftTechs ?? profile?.technologies ?? [];
  const topics = draftTopics ?? profile?.topics ?? [];
  const experienceLevel = draftLevel ?? profile?.experienceLevel ?? "INTERMEDIATE";
  const learningGoals = draftGoals ?? profile?.learningGoals ?? [];

  const updateMutation = useMutation({
    mutationFn: () =>
      updateContributorProfile({
        technologies,
        topics,
        experience_level: experienceLevel,
        learning_goals: learningGoals,
        preferred_issue_types: profile?.preferredIssueTypes || ["good first issue", "help wanted"],
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["github-contributor-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    },
  });

  const syncMutation = useMutation({
    mutationFn: syncContributorProfile,
    onSuccess: () => {
      setDraftTechs(null);
      setDraftTopics(null);
      setDraftLevel(null);
      setDraftGoals(null);
      void queryClient.invalidateQueries({ queryKey: ["github-contributor-profile"] });
    },
  });

  if (isLoading) {
    return (
      <div className="gc-profile-panel py-16 text-center text-sm text-slate-500">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-orange-800" />
        <p className="mt-2">Loading your developer Profile…</p>
      </div>
    );
  }

  if (isError || !profile) {
    return <div className="gc-profile-panel" role="alert"><p>We couldn’t load your contributor profile{error instanceof Error ? `: ${error.message}` : "."}</p><button type="button" className="gc-primary-action mt-4 px-4 py-2 text-xs font-semibold" onClick={() => void refetch()}>Try again</button></div>;
  }

  const toggleTech = (tech: string) => {
    setDraftTechs(technologies.includes(tech) ? technologies.filter((t) => t !== tech) : [...technologies, tech]);
  };

  const addCustomTech = () => {
    const trimmed = newTech.trim();
    if (trimmed && !technologies.includes(trimmed)) {
      setDraftTechs([...technologies, trimmed]);
    }
    setNewTech("");
  };

  return (
    <div className="gc-profile-content">
      <div className="gc-profile-toolbar">
        <button
          type="button"
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`} />
          Regenerate from GitHub
        </button>
      </div>

      <section className="gc-profile-overview" aria-label="Contributor profile summary">
        <article><small>CONNECTED GITHUB</small><strong>@{profile.githubUsername || "Contributor"}</strong><p>{profile.experienceSummary || "Skills are inferred from public GitHub metadata and can be refined below."}</p></article>
        <article><small>REPOSITORIES</small><strong>{profile.connectedRepositoriesCount}</strong><p>Connected repositories</p></article>
        <article><small>EXPERIENCE</small><strong>{experienceLevel.charAt(0) + experienceLevel.slice(1).toLowerCase()}</strong><p>Preferred contribution scope</p></article>
      </section>

      <p className="gc-profile-panel flex items-center gap-2 px-4 py-3 text-xs">
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>
          Skills below are inferred from public GitHub metadata ({profile?.githubUsername ? `@${profile.githubUsername}` : "connected account"}) and represent contribution interests, not verified certifications.
        </span>
      </p>

      <section className="gc-profile-panel space-y-6">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Technologies &amp; Languages</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {[...new Set([...POPULAR_TECHS, ...technologies])].map((tech) => {
              const active = technologies.includes(tech);
              return (
                <button
                  key={tech}
                  type="button"
                  onClick={() => toggleTech(tech)}
                  className={`inline-flex items-center gap-1 border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-orange-500 bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                  }`}
                >
                  {tech}
                  {active && <X className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={newTech}
              onChange={(e) => setNewTech(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomTech();
                }
              }}
              placeholder="Add another technology…"
              className="w-full max-w-xs rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-orange-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="button"
              onClick={addCustomTech}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        </div>

        <TokenEditor title="Topics you follow" values={topics} onChange={setDraftTopics} placeholder="Add a topic, such as accessibility" />
        <TokenEditor title="Learning goals" values={learningGoals} onChange={setDraftGoals} placeholder="Add a learning goal" />

        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Preferred Contribution Scope</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {(["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setDraftLevel(level)}
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  experienceLevel === level
                    ? "border-orange-500 bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {level.charAt(0) + level.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
          <span className="text-xs text-emerald-600 dark:text-emerald-400">
            {updateMutation.isError ? <span role="alert" className="text-rose-700">Could not save. Please try again.</span> : savedNotice ? (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Check className="h-3.5 w-3.5" /> Profile saved
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="gc-primary-action inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold disabled:opacity-50"
          >
            {updateMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save profile
          </button>
        </div>
      </section>
    </div>
  );
}

function TokenEditor({ title, values, onChange, placeholder }: { title: string; values: string[]; onChange: (values: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState("");
  const add = () => { const value = draft.trim(); if (value && !values.includes(value)) onChange([...values, value]); setDraft(""); };
  return <div className="gc-profile-token-editor"><h2>{title}</h2><div>{values.map((value) => <button type="button" key={value} aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}>{value} <X size={11} /></button>)}</div><div className="mt-3 flex gap-2"><input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(); } }} placeholder={placeholder} className="w-full max-w-sm px-3 py-2 text-xs" /><button type="button" className="border px-3 py-2 text-xs font-semibold" onClick={add}><Plus size={13} /> Add</button></div></div>;
}

const HIGHLIGHTS = [
  { icon: Code2, title: "Start with your technologies", detail: "GitCollab suggests them from your public GitHub metadata, and you can edit the list." },
  { icon: Target, title: "Set your preferences", detail: "Choose topics, learning goals, and the contribution scope you are comfortable with." },
  { icon: ListChecks, title: "Follow your progress", detail: "See your assigned issues, linked pull requests, and next step in connected repositories." },
];

export default function ProfilePage() {
  return (
    <PixelPage className="gc-profile-page" eyebrow="CONTRIBUTOR PROFILE" title="Make your next contribution count." description="Shape your GitHub profile and preferences so issue recommendations can better match the work you want to do.">
      <GithubOAuthGate title="Connect GitHub for your profile" description="Sign in to build a contributor profile that shapes your issue recommendations." highlights={HIGHLIGHTS}>
        <ContributionProgressPanel />
        <ProfileEditor />
      </GithubOAuthGate>
    </PixelPage>
  );
}
