import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  X,
  Sparkles,
  RefreshCw,
  Plus,
  Check,
  Award,
  Layers,
  BookOpen,
  Loader2,
} from "lucide-react";
import {
  getContributorProfile,
  updateContributorProfile,
  syncContributorProfile,
} from "../../api/githubDiscovery";

interface ContributorProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const POPULAR_TECHS = [
  "TypeScript", "JavaScript", "React", "Node.js", "Python",
  "Go", "Rust", "Java", "C++", "Docker", "Tailwind", "Next.js",
  "PostgreSQL", "GraphQL",
];

const POPULAR_TOPICS = [
  "devtools", "cli", "ai", "web", "frontend",
  "backend", "database", "security", "cloud", "ui",
];

export function ContributorProfileModal({ isOpen, onClose }: ContributorProfileModalProps) {
  if (!isOpen) return null;
  return <ContributorProfileModalContent onClose={onClose} />;
}

function ContributorProfileModalContent({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["github-contributor-profile"],
    queryFn: getContributorProfile,
  });

  const profile = data?.profile;

  const [draftTechnologies, setDraftTechnologies] = useState<string[] | null>(null);
  const [draftTopics, setDraftTopics] = useState<string[] | null>(null);
  const [draftExperienceLevel, setDraftExperienceLevel] = useState<"BEGINNER" | "INTERMEDIATE" | "ADVANCED" | null>(null);
  const [draftLearningGoals, setDraftLearningGoals] = useState<string[] | null>(null);
  const [newTech, setNewTech] = useState("");
  const [newGoal, setNewGoal] = useState("");
  const [successNotice, setSuccessNotice] = useState(false);

  const technologies = draftTechnologies ?? profile?.technologies ?? [];
  const topics = draftTopics ?? profile?.topics ?? [];
  const experienceLevel = draftExperienceLevel ?? profile?.experienceLevel ?? "INTERMEDIATE";
  const learningGoals = draftLearningGoals ?? profile?.learningGoals ?? [];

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
      queryClient.invalidateQueries({ queryKey: ["github-contributor-profile"] });
      queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] });
      setSuccessNotice(true);
      setTimeout(() => setSuccessNotice(false), 3000);
    },
  });

  const syncMutation = useMutation({
    mutationFn: syncContributorProfile,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["github-contributor-profile"] });
      queryClient.invalidateQueries({ queryKey: ["github-discovery-issues"] });
      setDraftTechnologies(res.profile.technologies);
      setDraftTopics(res.profile.topics);
      setDraftExperienceLevel(res.profile.experienceLevel);
      setDraftLearningGoals(res.profile.learningGoals);
      setSuccessNotice(true);
      setTimeout(() => setSuccessNotice(false), 3000);
    },
  });

  const handleAddTech = (item: string) => {
    const val = item.trim();
    if (val && !technologies.some((t) => t.toLowerCase() === val.toLowerCase())) {
      setDraftTechnologies([...technologies, val]);
      setNewTech("");
    }
  };

  const handleRemoveTech = (item: string) => {
    setDraftTechnologies(technologies.filter((t) => t !== item));
  };

  const handleAddTopic = (item: string) => {
    const val = item.trim().toLowerCase();
    if (val && !topics.includes(val)) {
      setDraftTopics([...topics, val]);
    }
  };

  const handleRemoveTopic = (item: string) => {
    setDraftTopics(topics.filter((t) => t !== item));
  };

  const handleAddGoal = (item: string) => {
    const val = item.trim();
    if (val && !learningGoals.some((g) => g.toLowerCase() === val.toLowerCase())) {
      setDraftLearningGoals([...learningGoals, val]);
      setNewGoal("");
    }
  };

  const handleRemoveGoal = (item: string) => {
    setDraftLearningGoals(learningGoals.filter((g) => g !== item));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-2xl rounded-3xl bg-white p-6 shadow-2xl border border-slate-200/90 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-100 text-orange-800">
              <Sparkles size={18} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">AI Contributor Profile</h2>
              <p className="text-xs text-slate-500">
                Personalize recommendations across all of GitHub based on your actual skills and goals.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Sync Status Banner */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 border border-slate-200/80 text-xs text-slate-600">
          <div>
            <span className="font-semibold text-slate-800">
              {profile?.githubUsername ? `@${profile.githubUsername}` : "Manual Contributor Mode"}
            </span>
            <span className="text-slate-400 ml-2">
              {profile?.inferredFromGithub ? "· Inferred from GitHub activity" : "· Custom profile active"}
            </span>
          </div>

          <button
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
          >
            <RefreshCw size={13} className={syncMutation.isPending ? "animate-spin text-orange-800" : ""} />
            <span>{syncMutation.isPending ? "Analyzing GitHub..." : "Re-sync from GitHub"}</span>
          </button>
        </div>

        {successNotice && (
          <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-semibold flex items-center gap-2">
            <Check size={15} />
            <span>Contributor profile updated. Recommendations have refreshed!</span>
          </div>
        )}

        {isLoading ? (
          <div className="py-12 text-center text-slate-500">
            <Loader2 size={24} className="animate-spin mx-auto text-orange-800 mb-2" />
            <p className="text-xs">Loading contributor profile...</p>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {/* Preferred Difficulty */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                <Award size={14} className="text-orange-800" />
                Target Contribution Difficulty
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "BEGINNER", label: "Beginner", desc: "Good first issues & docs" },
                  { id: "INTERMEDIATE", label: "Intermediate", desc: "Features & bugs" },
                  { id: "ADVANCED", label: "Advanced", desc: "Core architecture & RFCs" },
                ] as const).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setDraftExperienceLevel(tier.id)}
                    className={`rounded-2xl p-3 text-left border transition-all ${
                      experienceLevel === tier.id
                        ? "border-orange-700 bg-orange-50/60 ring-1 ring-orange-600 shadow-xs"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50"
                    }`}
                  >
                    <div className="font-semibold text-xs text-slate-900">{tier.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{tier.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Known Technologies */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                <Layers size={14} className="text-orange-800" />
                Known Technologies & Languages
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {technologies.map((tech) => (
                  <span
                    key={tech}
                    className="inline-flex items-center gap-1 rounded-full bg-orange-100 text-orange-800 px-3 py-1 text-xs font-semibold"
                  >
                    {tech}
                    <button
                      type="button"
                      onClick={() => handleRemoveTech(tech)}
                      className="hover:text-orange-950 p-0.5"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>

              {/* Add custom technology */}
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={newTech}
                  onChange={(e) => setNewTech(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddTech(newTech))}
                  placeholder="Add technology (e.g. Next.js, Rust)..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-orange-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddTech(newTech)}
                  className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  <Plus size={14} />
                </button>
              </div>

              {/* Suggestions */}
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                <span className="font-medium mr-1">Quick add:</span>
                {POPULAR_TECHS.filter((t) => !technologies.includes(t)).slice(0, 8).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleAddTech(t)}
                    className="rounded-md bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700 transition-colors"
                  >
                    +{t}
                  </button>
                ))}
              </div>
            </div>

            {/* Learning Goals */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                <BookOpen size={14} className="text-orange-800" />
                Areas or Technologies You Want to Learn
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {learningGoals.map((goal) => (
                  <span
                    key={goal}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-semibold"
                  >
                    {goal}
                    <button
                      type="button"
                      onClick={() => handleRemoveGoal(goal)}
                      className="hover:text-amber-950 p-0.5"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newGoal}
                  onChange={(e) => setNewGoal(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddGoal(newGoal))}
                  placeholder="e.g. WebAssembly, Distributed Systems, Go..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-orange-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddGoal(newGoal)}
                  className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            {/* Topics of Interest */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                Topics of Interest
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {topics.map((topic) => (
                  <span
                    key={topic}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-3 py-1 text-xs font-medium"
                  >
                    #{topic}
                    <button
                      type="button"
                      onClick={() => handleRemoveTopic(topic)}
                      className="hover:text-slate-900 p-0.5"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                <span className="font-medium mr-1">Suggestions:</span>
                {POPULAR_TOPICS.filter((t) => !topics.includes(t)).slice(0, 8).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleAddTopic(t)}
                    className="rounded-md bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700 transition-colors"
                  >
                    +#{t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-8 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-700 px-5 py-2 text-xs font-semibold text-white hover:bg-orange-800 shadow-xs transition-all active:scale-95 disabled:opacity-50"
          >
            {updateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            <span>Save Profile</span>
          </button>
        </div>
      </div>
    </div>
  );
}
