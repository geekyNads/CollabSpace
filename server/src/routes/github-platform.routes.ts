import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { workspaceContext } from "../middleware/workspaceContext.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validateBody } from "../middleware/validateBody.js";
import {
  ConnectGithubRepositorySchema,
  CreateGithubRepositoryInviteSchema,
  CreateGithubIssueCommentSchema,
  CreateGithubIssueSchema,
  DecideGithubIssueClaimSchema,
  MergeGithubPullRequestSchema,
  JoinGithubRepositorySchema,
  RequestGithubIssueClaimSchema,
  UpdateGithubRepositoryMemberSchema,
} from "../schemas/github-platform.schema.js";
import {
  deleteGithubRepository,
  getAvailableGithubRepositories,
  getConnectedGithubRepositories,
  getGithubActivity,
  getGithubContributors,
  getGithubContributorProfile,
  getGithubNotifications,
  getGithubIssueClaims,
  getGithubIssueDetail,
  getGithubIssues,
  getGithubOverview,
  getGithubPullRequests,
  getGithubRepositoryInviteCodes,
  getGithubRepositoryMembers,
  deleteGithubRepositoryInviteCode,
  deleteGithubRepositoryMember,
  patchGithubRepositoryMember,
  patchGithubNotificationRead,
  postGithubIssueClaim,
  postGithubIssueClaimDecision,
  postGithubIssue,
  postGithubIssueComment,
  postGithubIssueResolve,
  postGithubNotificationsRead,
  postGithubRepositoryInviteCode,
  postGithubRepositoryJoin,
  postGithubPullRequestMerge,
  postGithubRepository,
  postGithubRepositorySync,
} from "../controllers/github-platform.controller.js";

const router = Router();
const base = "/workspaces/:workspaceId/github";

router.post("/github/join", requireAuth, validateBody(JoinGithubRepositorySchema), postGithubRepositoryJoin);
router.get("/github/notifications", requireAuth, getGithubNotifications);
router.patch("/github/notifications/:notificationId/read", requireAuth, patchGithubNotificationRead);
router.post("/github/notifications/read-all", requireAuth, postGithubNotificationsRead);

router.get(`${base}/overview`, requireAuth, workspaceContext, getGithubOverview);
router.get(`${base}/repositories/available`, requireAuth, workspaceContext, getAvailableGithubRepositories);
router.get(`${base}/repositories`, requireAuth, workspaceContext, getConnectedGithubRepositories);
router.post(`${base}/repositories`, requireAuth, workspaceContext, requirePermission("CONNECT_GITHUB_REPOSITORY"), validateBody(ConnectGithubRepositorySchema), postGithubRepository);
router.delete(`${base}/repositories/:repositoryId`, requireAuth, workspaceContext, requirePermission("CONNECT_GITHUB_REPOSITORY"), deleteGithubRepository);
router.post(`${base}/repositories/:repositoryId/sync`, requireAuth, workspaceContext, requirePermission("CONNECT_GITHUB_REPOSITORY"), postGithubRepositorySync);
router.get(`${base}/repositories/:repositoryId/members`, requireAuth, workspaceContext, getGithubRepositoryMembers);
router.patch(`${base}/repositories/:repositoryId/members/:memberUserId`, requireAuth, workspaceContext, validateBody(UpdateGithubRepositoryMemberSchema), patchGithubRepositoryMember);
router.delete(`${base}/repositories/:repositoryId/members/:memberUserId`, requireAuth, workspaceContext, deleteGithubRepositoryMember);
router.get(`${base}/repositories/:repositoryId/invite-codes`, requireAuth, workspaceContext, getGithubRepositoryInviteCodes);
router.post(`${base}/repositories/:repositoryId/invite-codes`, requireAuth, workspaceContext, validateBody(CreateGithubRepositoryInviteSchema), postGithubRepositoryInviteCode);
router.delete(`${base}/repositories/:repositoryId/invite-codes/:codeId`, requireAuth, workspaceContext, deleteGithubRepositoryInviteCode);

router.get(`${base}/issues`, requireAuth, workspaceContext, getGithubIssues);
router.post(`${base}/issues`, requireAuth, workspaceContext, requirePermission("CREATE_GITHUB_ISSUE"), validateBody(CreateGithubIssueSchema), postGithubIssue);
router.get(`${base}/issues/:issueId`, requireAuth, workspaceContext, getGithubIssueDetail);
router.post(`${base}/issues/:issueId/comments`, requireAuth, workspaceContext, requirePermission("COMMENT_GITHUB_ISSUE"), validateBody(CreateGithubIssueCommentSchema), postGithubIssueComment);
router.get(`${base}/issues/:issueId/claims`, requireAuth, workspaceContext, getGithubIssueClaims);
router.post(`${base}/issues/:issueId/claims`, requireAuth, workspaceContext, validateBody(RequestGithubIssueClaimSchema), postGithubIssueClaim);
router.post(`${base}/issues/:issueId/claims/:claimId/decision`, requireAuth, workspaceContext, validateBody(DecideGithubIssueClaimSchema), postGithubIssueClaimDecision);
router.post(`${base}/issues/:issueId/resolve`, requireAuth, workspaceContext, requirePermission("RESOLVE_GITHUB_ISSUE"), postGithubIssueResolve);

router.get(`${base}/pull-requests`, requireAuth, workspaceContext, getGithubPullRequests);
router.post(`${base}/pull-requests/:pullRequestId/merge`, requireAuth, workspaceContext, requirePermission("MERGE_GITHUB_PULL_REQUEST"), validateBody(MergeGithubPullRequestSchema), postGithubPullRequestMerge);

router.get(`${base}/contributors`, requireAuth, workspaceContext, getGithubContributors);
router.get(`${base}/contributors/:contributorId`, requireAuth, workspaceContext, getGithubContributorProfile);
router.get(`${base}/activity`, requireAuth, workspaceContext, getGithubActivity);

export default router;
