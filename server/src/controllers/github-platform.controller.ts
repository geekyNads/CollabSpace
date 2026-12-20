import type { Request, Response } from "express";
import { routeParam } from "../lib/routeParam.js";
import {
  connectRepository,
  createRepositoryInviteCode,
  createIssue,
  createIssueComment,
  decideIssueClaim,
  getIssueDetail,
  joinRepositoryByCode,
  getGithubOverview as getGithubOverviewData,
  getContributorProfile as getContributorProfileData,
  listAvailableRepositories,
  listConnectedRepositories,
  listContributors,
  listGithubActivity,
  listGithubNotifications,
  markAllGithubNotificationsRead,
  markGithubNotificationRead,
  listIssueClaims,
  listIssues,
  listPullRequests,
  listRepositoryInviteCodes,
  listRepositoryMembers,
  mergePullRequest,
  removeRepository,
  removeRepositoryMember,
  requestIssueClaim,
  revokeRepositoryInviteCode,
  resolveIssue,
  syncGithubRepository,
  updateRepositoryMember,
} from "../services/github-platform.service.js";

function readTextQuery(req: Request, key: string, maxLength = 200) {
  const value = req.query[key];
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function readNumberQuery(req: Request, key: string, fallback: number) {
  const raw = readTextQuery(req, key, 12);
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export async function getGithubOverview(req: Request, res: Response) {
  res.json(await getGithubOverviewData(req.workspace!.id, req.user!.id));
}

export async function getAvailableGithubRepositories(req: Request, res: Response) {
  res.json({ repositories: await listAvailableRepositories(req.user!.id, readTextQuery(req, "query")) });
}

export async function getConnectedGithubRepositories(req: Request, res: Response) {
  res.json({ repositories: await listConnectedRepositories(req.workspace!.id, req.user!.id) });
}

export async function postGithubRepository(req: Request, res: Response) {
  const result = await connectRepository(req.user!.id, req.workspace!.id, req.body.githubId);
  res.status(201).json(result);
}

export async function deleteGithubRepository(req: Request, res: Response) {
  await removeRepository(req.workspace!.id, routeParam(req, "repositoryId"), req.user!.id);
  res.status(204).end();
}

export async function postGithubRepositorySync(req: Request, res: Response) {
  const sync = await syncGithubRepository(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId"));
  res.json({ sync });
}

export async function postGithubRepositoryInviteCode(req: Request, res: Response) {
  res.status(201).json(await createRepositoryInviteCode(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId"), req.body));
}

export async function postGithubRepositoryJoin(req: Request, res: Response) {
  res.json(await joinRepositoryByCode(req.user!.id, req.body.code));
}

export async function getGithubRepositoryMembers(req: Request, res: Response) {
  res.json({ members: await listRepositoryMembers(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId")) });
}

export async function patchGithubRepositoryMember(req: Request, res: Response) {
  res.json({ member: await updateRepositoryMember(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId"), routeParam(req, "memberUserId"), req.body) });
}

export async function deleteGithubRepositoryMember(req: Request, res: Response) {
  await removeRepositoryMember(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId"), routeParam(req, "memberUserId"));
  res.status(204).end();
}

export async function getGithubRepositoryInviteCodes(req: Request, res: Response) {
  res.json({ codes: await listRepositoryInviteCodes(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId")) });
}

export async function deleteGithubRepositoryInviteCode(req: Request, res: Response) {
  await revokeRepositoryInviteCode(req.user!.id, req.workspace!.id, routeParam(req, "repositoryId"), routeParam(req, "codeId"));
  res.status(204).end();
}

export async function getGithubIssues(req: Request, res: Response) {
  const repositoryId = readTextQuery(req, "repositoryId", 36);
  const state = readTextQuery(req, "state", 16);
  const search = readTextQuery(req, "search", 200);
  const author = readTextQuery(req, "author", 100);
  const label = readTextQuery(req, "label", 100);
  const result = await listIssues(req.workspace!.id, req.user!.id, {
    ...(repositoryId ? { repositoryId } : {}),
    ...(state ? { state } : {}),
    ...(search ? { search } : {}),
    ...(author ? { author } : {}),
    ...(label ? { label } : {}),
    ...(req.query.unassigned === "true" ? { unassigned: true } : {}),
    ...(readTextQuery(req, "sort", 16) === "recent" ? { sort: "recent" as const } : {}),
    page: readNumberQuery(req, "page", 1),
    limit: Math.min(100, readNumberQuery(req, "limit", 30)),
  });
  res.json(result);
}

export async function postGithubIssue(req: Request, res: Response) {
  const issue = await createIssue(req.user!.id, req.workspace!.id, req.body);
  res.status(201).json({ issue });
}

export async function getGithubIssueDetail(req: Request, res: Response) {
  res.json({ issue: await getIssueDetail(req.workspace!.id, req.user!.id, routeParam(req, "issueId")) });
}

export async function postGithubIssueComment(req: Request, res: Response) {
  const comment = await createIssueComment(req.user!.id, req.workspace!.id, routeParam(req, "issueId"), req.body.body);
  res.status(201).json({ comment });
}

export async function getGithubIssueClaims(req: Request, res: Response) {
  res.json({ claims: await listIssueClaims(req.workspace!.id, req.user!.id, routeParam(req, "issueId")) });
}

export async function postGithubIssueClaim(req: Request, res: Response) {
  res.status(201).json({ claim: await requestIssueClaim(req.user!.id, req.workspace!.id, routeParam(req, "issueId"), req.body.message) });
}

export async function postGithubIssueClaimDecision(req: Request, res: Response) {
  res.json({ claim: await decideIssueClaim(req.user!.id, req.workspace!.id, routeParam(req, "issueId"), routeParam(req, "claimId"), req.body.decision, req.body.note) });
}

export async function postGithubIssueResolve(req: Request, res: Response) {
  const issue = await resolveIssue(req.user!.id, req.workspace!.id, routeParam(req, "issueId"));
  res.json({ issue });
}

export async function getGithubPullRequests(req: Request, res: Response) {
  const repositoryId = readTextQuery(req, "repositoryId", 36);
  const state = readTextQuery(req, "state", 16);
  const search = readTextQuery(req, "search", 200);
  const author = readTextQuery(req, "author", 100);
  const reviewStatus = readTextQuery(req, "reviewStatus", 32);
  const result = await listPullRequests(req.workspace!.id, req.user!.id, {
    ...(repositoryId ? { repositoryId } : {}),
    ...(state ? { state } : {}),
    ...(search ? { search } : {}),
    ...(author ? { author } : {}),
    ...(reviewStatus ? { reviewStatus } : {}),
    page: readNumberQuery(req, "page", 1),
    limit: Math.min(100, readNumberQuery(req, "limit", 30)),
  });
  res.json(result);
}

export async function postGithubPullRequestMerge(req: Request, res: Response) {
  const pullRequest = await mergePullRequest(req.user!.id, req.workspace!.id, routeParam(req, "pullRequestId"), req.body.method);
  res.json({ pullRequest });
}

export async function getGithubContributors(req: Request, res: Response) {
  res.json({ contributors: await listContributors(req.workspace!.id, req.user!.id, readTextQuery(req, "repositoryId", 36) || undefined) });
}

export async function getGithubContributorProfile(req: Request, res: Response) {
  res.json(await getContributorProfileData(req.workspace!.id, req.user!.id, routeParam(req, "contributorId")));
}

export async function getGithubActivity(req: Request, res: Response) {
  const repositoryId = readTextQuery(req, "repositoryId", 36);
  const eventType = readTextQuery(req, "eventType", 80);
  const actor = readTextQuery(req, "actor", 100);
  res.json(await listGithubActivity(req.workspace!.id, req.user!.id, {
    page: readNumberQuery(req, "page", 1),
    ...(repositoryId ? { repositoryId } : {}),
    ...(eventType ? { eventType } : {}),
    ...(actor ? { actor } : {}),
  }));
}

export async function getGithubNotifications(req: Request, res: Response) {
  res.json(await listGithubNotifications(req.user!.id));
}

export async function patchGithubNotificationRead(req: Request, res: Response) {
  await markGithubNotificationRead(req.user!.id, routeParam(req, "notificationId"));
  res.status(204).end();
}

export async function postGithubNotificationsRead(req: Request, res: Response) {
  await markAllGithubNotificationsRead(req.user!.id);
  res.status(204).end();
}
