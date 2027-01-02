export const ISSUE_PROGRAMS = ["gsoc", "swoc"] as const;
export type IssueProgram = (typeof ISSUE_PROGRAMS)[number];
export type ProgramFilter = IssueProgram | "untagged" | "all";

// Only an exact label counts. Issue text and similar labels such as "gsoc-ideas" never tag an issue.
export function issuePrograms(labels: Array<{ name: string }> | null | undefined): IssueProgram[] {
  const names = new Set((labels ?? []).map((label) => label.name.trim().toLowerCase()));
  return ISSUE_PROGRAMS.filter((program) => names.has(program));
}

export function matchesProgram(labels: Array<{ name: string }> | null | undefined, filter: ProgramFilter): boolean {
  if (filter === "all") return true;
  const programs = issuePrograms(labels);
  return filter === "untagged" ? programs.length === 0 : programs.includes(filter);
}
