import { prisma } from "../db/prisma.js";
import { matchesProgram, type ProgramFilter } from "../lib/issue-programs.js";

export interface SaveIssueInput {
  issue_key: string;
  github_id?: string | null | undefined;
  repository_owner: string;
  repository_name: string;
  repository_full_name: string;
  number: number;
  title: string;
  body_snippet?: string | null | undefined;
  html_url: string;
  state?: string | undefined;
  language?: string | null | undefined;
  labels?: Array<{ name: string; color?: string | null | undefined; description?: string | null | undefined }> | undefined;
  author_login?: string | null | undefined;
  author_avatar_url?: string | null | undefined;
  comments_count?: number | undefined;
  reactions_count?: number | undefined;
  is_assigned?: boolean | undefined;
  match_reason?: string | null | undefined;
}

export async function listSavedIssues(userId: string, input: { search?: string | undefined; page?: number | undefined; limit?: number | undefined; program?: ProgramFilter | undefined }) {
  const page = Math.max(1, input.page ?? 1);
  const limit = Math.min(100, Math.max(1, input.limit ?? 25));
  const search = input.search?.trim();

  const where = {
    user_id: userId,
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" as const } },
            { repository_full_name: { contains: search, mode: "insensitive" as const } },
            { body_snippet: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const program = input.program ?? "all";
  let ids: string[] | null = null;
  if (program !== "all") {
    // Labels are JSON with free-form casing, so match them here, then page over the matches.
    const saved = await prisma.github_saved_issues.findMany({ where, orderBy: { created_at: "desc" }, select: { id: true, labels: true } });
    ids = saved.filter((item) => matchesProgram(item.labels as Array<{ name: string }> | null, program)).map((item) => item.id);
  }

  const [items, total] = await Promise.all([
    prisma.github_saved_issues.findMany({
      where: ids ? { id: { in: ids.slice((page - 1) * limit, page * limit) }, user_id: userId } : where,
      orderBy: { created_at: "desc" },
      ...(ids ? {} : { skip: (page - 1) * limit, take: limit }),
    }),
    ids ? ids.length : prisma.github_saved_issues.count({ where }),
  ]);

  return {
    items: items.map((item) => ({
      ...item,
      labels: (item.labels as Array<{ name: string; color?: string; description?: string }>) || [],
    })),
    page,
    limit,
    total,
  };
}

export async function saveIssue(userId: string, input: SaveIssueInput) {
  const saved = await prisma.github_saved_issues.upsert({
    where: {
      user_id_issue_key: {
        user_id: userId,
        issue_key: input.issue_key,
      },
    },
    create: {
      user_id: userId,
      issue_key: input.issue_key,
      github_id: input.github_id ?? null,
      repository_owner: input.repository_owner,
      repository_name: input.repository_name,
      repository_full_name: input.repository_full_name,
      number: input.number,
      title: input.title,
      body_snippet: input.body_snippet ?? null,
      html_url: input.html_url,
      state: input.state ?? "open",
      language: input.language ?? null,
      labels: input.labels ?? [],
      author_login: input.author_login ?? null,
      author_avatar_url: input.author_avatar_url ?? null,
      comments_count: input.comments_count ?? 0,
      reactions_count: input.reactions_count ?? 0,
      is_assigned: Boolean(input.is_assigned),
      match_reason: input.match_reason ?? null,
    },
    update: {
      title: input.title,
      body_snippet: input.body_snippet ?? null,
      state: input.state ?? "open",
      labels: input.labels ?? [],
      comments_count: input.comments_count ?? 0,
      reactions_count: input.reactions_count ?? 0,
      is_assigned: Boolean(input.is_assigned),
      match_reason: input.match_reason ?? null,
      updated_at: new Date(),
    },
  });

  return saved;
}

export async function unsaveIssue(userId: string, issueKey: string) {
  await prisma.github_saved_issues.deleteMany({
    where: {
      user_id: userId,
      issue_key: issueKey,
    },
  });
  return { success: true };
}

export async function recordIssueFeedback(
  userId: string,
  issueKey: string,
  feedbackType: string,
  reason?: string | null
) {
  const record = await prisma.github_issue_feedback.create({
    data: {
      user_id: userId,
      issue_key: issueKey,
      feedback_type: feedbackType,
      reason: reason?.trim() || null,
    },
  });
  return record;
}

export async function getUserHiddenIssueKeys(userId: string): Promise<Set<string>> {
  const hidden = await prisma.github_issue_feedback.findMany({
    where: {
      user_id: userId,
      feedback_type: { in: ["HIDDEN", "NOT_RELEVANT"] },
    },
    select: { issue_key: true },
  });
  return new Set(hidden.map((h) => h.issue_key));
}

export async function getUserSavedIssueKeys(userId: string): Promise<Set<string>> {
  const saved = await prisma.github_saved_issues.findMany({
    where: { user_id: userId },
    select: { issue_key: true },
  });
  return new Set(saved.map((s) => s.issue_key));
}
