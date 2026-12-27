import type { Request, Response } from "express";
import { routeParam } from "../lib/routeParam.js";
import {
  IssueSearchQuerySchema,
  UpdateContributorProfileSchema,
  SaveGithubIssueSchema,
  IssueFeedbackSchema,
} from "../schemas/github-discovery.schema.js";
import { searchIssues } from "../services/github-issue-discovery.service.js";
import {
  getOrCreateContributorProfile,
  syncContributorProfile,
  updateContributorProfile,
} from "../services/github-contributor-profile.service.js";
import {
  listSavedIssues,
  saveIssue,
  unsaveIssue,
  recordIssueFeedback,
} from "../services/github-saved-issues.service.js";
import { getIssueDetailAndContributionPrep } from "../services/github-issue-detail.service.js";
import { getContributionProgress as loadContributionProgress } from "../services/github-contribution-progress.service.js";
import { badRequest } from "../lib/AppError.js";

export async function getDiscoveryIssues(req: Request, res: Response) {
  const query = IssueSearchQuerySchema.parse(req.query);
  const result = await searchIssues(req.user!.id, query);
  res.json(result);
}

export async function getContributorProfile(req: Request, res: Response) {
  const profile = await getOrCreateContributorProfile(req.user!.id);
  res.json({ profile });
}

export async function putContributorProfile(req: Request, res: Response) {
  const input = UpdateContributorProfileSchema.parse(req.body);
  const profile = await updateContributorProfile(req.user!.id, {
    technologies: input.technologies,
    topics: input.topics,
    experience_level: input.experience_level,
    learning_goals: input.learning_goals,
    preferred_issue_types: input.preferred_issue_types,
    experience_summary: input.experience_summary ?? null,
  });
  res.json({ profile });
}

export async function postContributorProfileSync(req: Request, res: Response) {
  const profile = await syncContributorProfile(req.user!.id);
  res.json({ profile });
}

export async function getContributionProgress(req: Request, res: Response) {
  res.json(await loadContributionProgress(req.user!.id));
}

export async function getIssueDetail(req: Request, res: Response) {
  const owner = routeParam(req, "owner");
  const repo = routeParam(req, "repo");
  const rawNumber = routeParam(req, "number");
  const issueNumber = Number.parseInt(rawNumber, 10);
  if (!owner || !repo || !Number.isSafeInteger(issueNumber) || issueNumber <= 0) {
    throw badRequest("Invalid owner, repo, or issue number.");
  }
  const detail = await getIssueDetailAndContributionPrep(req.user!.id, owner, repo, issueNumber);
  res.json({ issue: detail });
}

export async function getSavedIssues(req: Request, res: Response) {
  const page = Number.parseInt(String(req.query.page || "1"), 10);
  const limit = Number.parseInt(String(req.query.limit || "25"), 10);
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const result = await listSavedIssues(req.user!.id, { page, limit, search });
  res.json(result);
}

export async function postSaveIssue(req: Request, res: Response) {
  const input = SaveGithubIssueSchema.parse(req.body);
  const saved = await saveIssue(req.user!.id, {
    issue_key: input.issue_key,
    github_id: input.github_id ?? null,
    repository_owner: input.repository_owner,
    repository_name: input.repository_name,
    repository_full_name: input.repository_full_name,
    number: input.number,
    title: input.title,
    body_snippet: input.body_snippet ?? null,
    html_url: input.html_url,
    state: input.state,
    language: input.language ?? null,
    labels: input.labels,
    author_login: input.author_login ?? null,
    author_avatar_url: input.author_avatar_url ?? null,
    comments_count: input.comments_count,
    reactions_count: input.reactions_count,
    is_assigned: input.is_assigned,
    match_reason: input.match_reason ?? null,
  });
  res.status(201).json({ saved });
}

export async function deleteSaveIssue(req: Request, res: Response) {
  const rawKey = routeParam(req, "issueKey");
  const issueKey = decodeURIComponent(rawKey);
  if (!issueKey) throw badRequest("Invalid issue key.");
  await unsaveIssue(req.user!.id, issueKey);
  res.status(204).end();
}

export async function postIssueFeedback(req: Request, res: Response) {
  const input = IssueFeedbackSchema.parse(req.body);
  const feedback = await recordIssueFeedback(req.user!.id, input.issue_key, input.feedback_type, input.reason ?? null);
  res.status(201).json({ feedback });
}
