import type { DiscoveryIssue } from "../api/githubDiscovery";

export interface ProjectPlan {
  enabled: boolean;
  goals: string;
  technologies: string[];
  difficulty: "" | DiscoveryIssue["estimatedDifficulty"];
  labels: string[];
}

export interface PlanMatch {
  score: number;
  reasons: string[];
}

export const EMPTY_PLAN: ProjectPlan = { enabled: false, goals: "", technologies: [], difficulty: "", labels: [] };

const WEIGHTS = { technologies: 40, goals: 25, labels: 20, difficulty: 15 };
const COMMON_WORDS = new Set([
  "about", "add", "also", "and", "are", "better", "build", "can", "create", "for", "from", "have", "into", "improve", "make", "more",
  "new", "our", "project", "should", "support", "that", "the", "their", "them", "this", "use", "user", "users", "using", "want", "when", "will", "with", "you", "your",
]);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const mentions = (text: string, term: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}+#])`, "iu").test(text);

export const parseList = (value: string) =>
  value.split(",").map((item) => item.trim()).filter((item, index, all) => item && all.findIndex((other) => same(other, item)) === index);

export const isPlanEmpty = (plan: ProjectPlan) => !plan.goals.trim() && !plan.technologies.length && !plan.difficulty && !plan.labels.length;

export const goalKeywords = (goals: string) =>
  [...new Set(goals.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((word) => !COMMON_WORDS.has(word));

/** Scores an issue against only the parts of the plan that are filled in. */
export function matchPlan(issue: DiscoveryIssue, plan: ProjectPlan): PlanMatch {
  const text = `${issue.title} ${issue.body ?? ""}`;
  const reasons: string[] = [];
  let earned = 0;
  let possible = 0;

  if (plan.technologies.length) {
    possible += WEIGHTS.technologies;
    const matched = plan.technologies.filter((technology) =>
      issue.technologiesInvolved.some((name) => same(name, technology)) ||
      // The server already detects Go. Searching for it here would match the verb.
      (!same(technology, "go") && mentions(text, technology)));
    earned += (WEIGHTS.technologies * matched.length) / plan.technologies.length;
    if (matched.length) reasons.push(`Uses ${matched.join(", ")}`);
  }

  const keywords = goalKeywords(plan.goals);
  if (keywords.length) {
    possible += WEIGHTS.goals;
    const matched = keywords.filter((word) => mentions(text, word));
    // Three shared words are enough, so a detailed goal is not a disadvantage.
    earned += WEIGHTS.goals * Math.min(1, matched.length / Math.min(3, keywords.length));
    if (matched.length) reasons.push(`Mentions ${matched.slice(0, 3).map((word) => `“${word}”`).join(", ")} from your goals`);
  }

  if (plan.labels.length) {
    possible += WEIGHTS.labels;
    const matched = plan.labels.filter((label) => issue.labels.some(({ name }) => same(name, label)));
    if (matched.length) {
      earned += WEIGHTS.labels;
      reasons.push(`Labelled ${matched.join(", ")}`);
    }
  }

  if (plan.difficulty) {
    possible += WEIGHTS.difficulty;
    if (issue.estimatedDifficulty === plan.difficulty) {
      earned += WEIGHTS.difficulty;
      reasons.push(`Estimated as ${plan.difficulty.toLowerCase()}`);
    }
  }

  return { score: possible ? Math.round((earned / possible) * 100) : 0, reasons };
}

/** Adds plan matches. Reorders only for "best match", so any other chosen sort is kept. */
export function applyPlan(issues: DiscoveryIssue[], plan: ProjectPlan, sort: string | undefined): Array<{ issue: DiscoveryIssue; planMatch?: PlanMatch }> {
  if (!plan.enabled || isPlanEmpty(plan)) return issues.map((issue) => ({ issue }));
  const matched = issues.map((issue) => ({ issue, planMatch: matchPlan(issue, plan) }));
  return !sort || sort === "best-match" ? matched.sort((a, b) => b.planMatch.score - a.planMatch.score) : matched;
}

// Kept per account, so people who share a browser do not see each other's plan.
const storageKey = (userId: string) => `gitcollab_project_plan:${userId}`;
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export function loadPlan(userId: string): ProjectPlan {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null") as Partial<Record<keyof ProjectPlan, unknown>> | null;
    if (!saved || typeof saved !== "object") return EMPTY_PLAN;
    return {
      enabled: saved.enabled === true,
      goals: typeof saved.goals === "string" ? saved.goals : "",
      technologies: strings(saved.technologies),
      difficulty: (["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const).find((level) => level === saved.difficulty) ?? "",
      labels: strings(saved.labels),
    };
  } catch {
    return EMPTY_PLAN;
  }
}

/** Returns false when the browser blocks storage. The plan still works until the page closes. */
export function savePlan(userId: string, plan: ProjectPlan): boolean {
  try {
    if (isPlanEmpty(plan)) localStorage.removeItem(storageKey(userId));
    else localStorage.setItem(storageKey(userId), JSON.stringify(plan));
    return true;
  } catch {
    return false;
  }
}
