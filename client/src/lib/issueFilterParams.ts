import type { DiscoveryTab, SearchIssuesParams } from "../api/githubDiscovery";

export const DEFAULT_DISCOVERY_TAB: DiscoveryTab = "for-you";

export const DEFAULT_ISSUE_FILTERS: SearchIssuesParams = {
  tab: DEFAULT_DISCOVERY_TAB,
  query: "",
  language: "",
  label: "",
  difficulty: "ALL",
  assignment: "all",
  relationship: "all",
  program: "all",
  sort: "best-match",
  page: 1,
  limit: 20,
};

const TABS: readonly DiscoveryTab[] = [
  "for-you",
  "explore",
  "unassigned",
  "my-repositories",
  "contributing",
  "assigned-to-me",
  "saved",
  "workspace-tasks",
];

const DIFFICULTIES: readonly NonNullable<SearchIssuesParams["difficulty"]>[] = [
  "BEGINNER",
  "INTERMEDIATE",
  "ADVANCED",
  "ALL",
];

const ASSIGNMENTS: readonly NonNullable<SearchIssuesParams["assignment"]>[] = [
  "unassigned",
  "assigned-me",
  "assigned-other",
  "all",
];

const RELATIONSHIPS: readonly NonNullable<SearchIssuesParams["relationship"]>[] = [
  "all",
  "my-repos",
  "contributing",
  "contributed-previously",
  "external",
];

const PROGRAMS: readonly NonNullable<SearchIssuesParams["program"]>[] = ["all", "gsoc", "swoc", "untagged"];

const SORTS: readonly NonNullable<SearchIssuesParams["sort"]>[] = [
  "best-match",
  "updated",
  "recent",
  "oldest",
  "comments",
  "reactions",
  "easiest",
  "hardest",
  "learning-value",
];

/** Query keys owned by the issue discovery filters. */
export const ISSUE_FILTER_PARAM_KEYS = [
  "tab",
  "q",
  "language",
  "label",
  "difficulty",
  "assignment",
  "relationship",
  "program",
  "sort",
  "page",
  "limit",
] as const;

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function positiveInt(value: string | null): number | undefined {
  if (value === null) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export interface ParsedIssueFilters {
  tab: DiscoveryTab;
  filters: SearchIssuesParams;
}

/**
 * Read discovery tab/filters from URL query params. Unknown enum values and
 * non-positive page/limit fall back to the defaults, so a hand-edited or
 * stale shared link still loads a valid view.
 */
export function parseIssueFilterParams(params: URLSearchParams): ParsedIssueFilters {
  const tab = oneOf(params.get("tab"), TABS) ?? DEFAULT_DISCOVERY_TAB;
  const difficultyRaw = params.get("difficulty");
  const difficulty =
    oneOf(difficultyRaw?.toUpperCase() ?? null, DIFFICULTIES) ?? DEFAULT_ISSUE_FILTERS.difficulty;

  const filters: SearchIssuesParams = {
    tab,
    query: params.get("q") ?? "",
    language: params.get("language") ?? "",
    label: params.get("label") ?? "",
    difficulty,
    assignment: oneOf(params.get("assignment"), ASSIGNMENTS) ?? DEFAULT_ISSUE_FILTERS.assignment,
    relationship:
      oneOf(params.get("relationship"), RELATIONSHIPS) ?? DEFAULT_ISSUE_FILTERS.relationship,
    program: oneOf(params.get("program"), PROGRAMS) ?? DEFAULT_ISSUE_FILTERS.program,
    sort: oneOf(params.get("sort"), SORTS) ?? DEFAULT_ISSUE_FILTERS.sort,
    page: positiveInt(params.get("page")) ?? DEFAULT_ISSUE_FILTERS.page,
    limit: positiveInt(params.get("limit")) ?? DEFAULT_ISSUE_FILTERS.limit,
  };

  return { tab, filters };
}

/**
 * Serialize discovery tab/filters to URL query params, omitting defaults so
 * the plain /issues URL stays clean. Resetting filters therefore clears the
 * params (apart from a non-default tab).
 */
export function serializeIssueFilterParams(
  tab: DiscoveryTab,
  filters: SearchIssuesParams,
): URLSearchParams {
  const params = new URLSearchParams();

  if (tab !== DEFAULT_DISCOVERY_TAB) params.set("tab", tab);
  if (filters.query?.trim()) params.set("q", filters.query.trim());
  if (filters.language?.trim()) params.set("language", filters.language.trim());
  if (filters.label?.trim()) params.set("label", filters.label.trim());
  if (filters.difficulty && filters.difficulty !== DEFAULT_ISSUE_FILTERS.difficulty) {
    params.set("difficulty", filters.difficulty);
  }
  if (filters.assignment && filters.assignment !== DEFAULT_ISSUE_FILTERS.assignment) {
    params.set("assignment", filters.assignment);
  }
  if (filters.relationship && filters.relationship !== DEFAULT_ISSUE_FILTERS.relationship) {
    params.set("relationship", filters.relationship);
  }
  if (filters.program && filters.program !== DEFAULT_ISSUE_FILTERS.program) {
    params.set("program", filters.program);
  }
  if (filters.sort && filters.sort !== DEFAULT_ISSUE_FILTERS.sort) {
    params.set("sort", filters.sort);
  }
  if (filters.page && filters.page !== DEFAULT_ISSUE_FILTERS.page) {
    params.set("page", String(filters.page));
  }
  if (filters.limit && filters.limit !== DEFAULT_ISSUE_FILTERS.limit) {
    params.set("limit", String(filters.limit));
  }

  return params;
}
