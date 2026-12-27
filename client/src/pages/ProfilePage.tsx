import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import ContributionProgressPanel from "../components/github/ContributionProgressPanel";
import {
  getContributorProfile,
  syncContributorProfile,
  updateContributorProfile,
} from "../api/githubDiscovery";

const POPULAR_TECHS = [
  "TypeScript", "JavaScript", "React", "Node.js", "Python",
  "Go", "Rust", "Java", "Docker", "PostgreSQL", "GraphQL",
];

function ProfileEditor() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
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
      <div className="py-16 text-center text-sm text-slate-500">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-orange-800" />
        <p className="mt-2">Loading your developer Profile…</p>
      </div>
    );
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
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">Profile</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Inferred skills and preferences from your GitHub activity. Edit anytime to refine Issue recommendations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => syncMutation.mutate()}
          disabled={syncMutation.isPending}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`} />
          Regenerate from GitHub
        </button>
      </header>

      <p className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-800 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
        <Sparkles className="h-4 w-4 shrink-0" />
        <span>
          Skills below are inferred from public GitHub metadata ({profile?.githubUsername ? `@${profile.githubUsername}` : "connected account"}) and represent contribution interests, not verified certifications.
        </span>
      </p>

      <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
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
                  className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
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
            {savedNotice ? (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Check className="h-3.5 w-3.5" /> Profile saved
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-orange-700"
          >
            {updateMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save Profile
          </button>
        </div>
      </section>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <GithubOAuthGate
      title="Connect GitHub for your Profile"
      description="Sign in with GitHub OAuth to infer your technologies, customize your contribution preferences, and personalize Issue recommendations."
    >
      <ContributionProgressPanel />
      <ProfileEditor />
    </GithubOAuthGate>
  );
}
