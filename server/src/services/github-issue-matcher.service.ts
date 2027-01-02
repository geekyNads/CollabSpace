import { issuePrograms, type IssueProgram } from "../lib/issue-programs.js";
import type { ContributorProfileData } from "./github-contributor-profile.service.js";

export interface CandidateIssue {
  id: number | string;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  comments: number;
  reactions?: { total_count?: number | undefined; "+1"?: number | undefined } | undefined;
  user?: { login: string; avatar_url: string } | undefined;
  labels: Array<{ name: string; color?: string | null | undefined; description?: string | null | undefined }>;
  assignees?: Array<{ login: string; avatar_url: string }> | undefined;
  repository_url?: string | undefined;
  repository_owner?: string | undefined;
  repository_name?: string | undefined;
  repository_full_name?: string | undefined;
  language?: string | null | undefined;
  created_at: string;
  updated_at: string;
}

export interface ScoredIssue extends CandidateIssue {
  matchScore: number;
  recommendationCategory: "BEST_MATCH" | "GOOD_FIRST_ISSUE" | "BEGINNER_FRIENDLY" | "STRETCH_GOAL" | "LEARN_NEW";
  estimatedDifficulty: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  whyItMatches: string;
  technologiesInvolved: string[];
  programs: IssueProgram[];
  learningValue: string;
  requirements: string[];
  blockers: string[];
  isUnassigned: boolean;
  repositoryRelationship: "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL";
  isSaved?: boolean | undefined;
}

const BEGINNER_LABELS = new Set([
  "good first issue",
  "good-first-issue",
  "beginner",
  "beginner-friendly",
  "easy",
  "starter",
  "first-timers-only",
  "documentation",
  "docs",
]);

const ADVANCED_LABELS = new Set([
  "architecture",
  "rfc",
  "performance",
  "security",
  "complex",
  "breaking-change",
  "refactor",
  "core",
]);

const KNOWN_LANGUAGES = [
  "TypeScript", "JavaScript", "Python", "Go", "Rust", "Java", "C++", "C#",
  "React", "Node.js", "Vue", "Next.js", "Docker", "PostgreSQL", "Tailwind",
  "GraphQL", "Ruby", "PHP", "Swift", "Kotlin",
];

// Match whole names, so "JavaScript" is not read as Java. Versions such as "Python3" still match.
// "Go" is also a common verb, so it needs its capital letter and must not start "Go to".
const LANGUAGE_PATTERNS = KNOWN_LANGUAGES.map((name) => ({
  name,
  pattern: name === "Go"
    ? /(?<![A-Za-z0-9])(?:Go(?! to\b)|[Gg]olang)(?![A-Za-z])/
    : new RegExp(`(?<![a-z0-9])${name.replace(/[.+]/g, "\\$&")}(?![a-z+#])`, "i"),
}));

export function scoreAndRankIssues(
  issues: CandidateIssue[],
  profile: ContributorProfileData,
  relationships: Map<string, "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL">,
  savedKeys: Set<string>
): ScoredIssue[] {
  const scored = issues.map((issue) => {
    const isUnassigned = !issue.assignees || issue.assignees.length === 0;
    const labelNames = (issue.labels || []).map((l) => l.name.toLowerCase());
    const titleAndBody = `${issue.title} ${issue.body || ""}`;

    // 1. Detect technologies involved
    const detectedTech = new Set<string>();
    if (issue.language) detectedTech.add(issue.language);
    for (const { name, pattern } of LANGUAGE_PATTERNS) {
      if (pattern.test(titleAndBody)) detectedTech.add(name);
    }
    const techList = Array.from(detectedTech);

    // 2. Compute tech & profile alignment
    let techScore = 0;
    const matchingTech = techList.filter((tech) =>
      profile.technologies.some((userTech) => userTech.toLowerCase() === tech.toLowerCase())
    );
    if (matchingTech.length > 0) {
      techScore = Math.min(40, matchingTech.length * 20);
    } else if (techList.length === 0) {
      // General issue (docs, config)
      techScore = 15;
    }

    // 3. Compute learning goals alignment
    let learningScore = 0;
    const matchingLearning = techList.filter((tech) =>
      profile.learningGoals.some((goal) => goal.toLowerCase() === tech.toLowerCase())
    );
    if (matchingLearning.length > 0) {
      learningScore = 20;
    }

    // 4. Estimate difficulty
    let estimatedDifficulty: "BEGINNER" | "INTERMEDIATE" | "ADVANCED" = "INTERMEDIATE";
    const hasBeginnerLabel = labelNames.some((l) => BEGINNER_LABELS.has(l));
    const hasAdvancedLabel = labelNames.some((l) => ADVANCED_LABELS.has(l));

    if (hasBeginnerLabel || (issue.body && issue.body.length < 300 && issue.comments < 3)) {
      estimatedDifficulty = "BEGINNER";
    } else if (hasAdvancedLabel || (issue.body && issue.body.length > 2500) || issue.comments > 15) {
      estimatedDifficulty = "ADVANCED";
    }

    // Alignment with user's desired difficulty
    let difficultyScore = 15;
    if (profile.experienceLevel === estimatedDifficulty) {
      difficultyScore = 25;
    }

    // 5. Unassigned & activity scores
    const unassignedScore = isUnassigned ? 15 : 0;
    const recencyDays = (Date.now() - new Date(issue.updated_at).getTime()) / (1000 * 60 * 60 * 24);
    const activityScore = recencyDays < 7 ? 10 : recencyDays < 30 ? 5 : 0;

    // Total score bounded [20, 100]
    let totalScore = Math.min(100, Math.max(25, techScore + learningScore + difficultyScore + unassignedScore + activityScore));

    // 6. Recommendation Category
    let category: ScoredIssue["recommendationCategory"] = "BEST_MATCH";
    if (matchingLearning.length > 0) {
      category = "LEARN_NEW";
    } else if (hasBeginnerLabel) {
      category = "GOOD_FIRST_ISSUE";
    } else if (estimatedDifficulty === "BEGINNER") {
      category = "BEGINNER_FRIENDLY";
    } else if (estimatedDifficulty === "ADVANCED" || totalScore > 85) {
      category = totalScore > 85 && isUnassigned ? "BEST_MATCH" : "STRETCH_GOAL";
    }

    // 7. Grounded explanation
    const repoKey = issue.repository_full_name || `${issue.repository_owner}/${issue.repository_name}`;
    const relationship = relationships.get(repoKey) || "EXTERNAL";

    let whyItMatches = "";
    if (relationship === "OWNED_BY_YOU") {
      whyItMatches = "This is your own repository. This issue is open and ready for your attention.";
    } else if (relationship === "COLLABSPACE_MEMBER") {
      whyItMatches = `You are a member of ${repoKey} in CollabSpace. ${
        matchingTech.length ? `It uses ${matchingTech.join(", ")} from your skill set.` : "Ready for team contribution."
      }`;
    } else if (matchingTech.length > 0 && isUnassigned && hasBeginnerLabel) {
      whyItMatches = `Matches your experience in ${matchingTech.join(", ")}. It is unassigned and marked '${labelNames.find((l) => BEGINNER_LABELS.has(l)) || "good first issue"}', making it a prime candidate.`;
    } else if (matchingTech.length > 0) {
      whyItMatches = `Aligns with your ${matchingTech.join(" and ")} background. ${
        isUnassigned ? "Currently unassigned and open for PRs." : "Open issue matching your stack."
      }`;
    } else if (matchingLearning.length > 0) {
      whyItMatches = `Involves ${matchingLearning.join(", ")}, which matches your learning goals. A great opportunity to expand your portfolio.`;
    } else {
      whyItMatches = `Active open source issue in ${repoKey}${
        issue.language ? ` written in ${issue.language}` : ""
      }. ${isUnassigned ? "No assignees currently assigned." : ""}`;
    }

    const learningValue = matchingLearning.length
      ? `Hands-on practice with ${matchingLearning.join(", ")} in an active repository.`
      : matchingTech.length
      ? `Deepening real-world ${matchingTech.join(", ")} contribution experience.`
      : `Contributing to open-source software and collaborating with maintainers.`;

    const requirements = [
      isUnassigned ? "Open for assignment" : "Currently has assignees; verify availability",
      matchingTech.length ? `Familiarity with ${matchingTech.join(" or ")}` : "Read repository guidelines",
    ];

    const blockers = [];
    if (!isUnassigned) blockers.push("An assignee is already attached. Confirm with maintainer before starting work.");
    if (issue.comments > 10) blockers.push("Discussion is active. Review existing comments for prior work.");

    const issueKey = `${repoKey}#${issue.number}`;

    return {
      ...issue,
      matchScore: totalScore,
      recommendationCategory: category,
      estimatedDifficulty,
      whyItMatches,
      technologiesInvolved: techList,
      programs: issuePrograms(issue.labels),
      learningValue,
      requirements,
      blockers,
      isUnassigned,
      repositoryRelationship: relationship,
      isSaved: savedKeys.has(issueKey),
    };
  });

  return scored;
}
