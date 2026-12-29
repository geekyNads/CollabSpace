import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { workspaceContext } from "../middleware/workspaceContext.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { getConnectedRepoAtlas, getPublicIssue, getPublicRepoAtlas, getRepoAtlasJobStatus, getRepositoryTaskCodeLinks, postConnectedRepoAtlas, postConnectedRepoAtlasStep, postPublicRepoAtlas, postPublicRepoAtlasStep, postRepositoryContextExport, putRepositoryTaskCodeLinks } from "../controllers/repo-atlas.controller.js";

const router = Router();
router.get("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture", requireAuth, workspaceContext, getConnectedRepoAtlas);
router.post("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/generate", requireAuth, workspaceContext, postConnectedRepoAtlas);
router.post("/workspaces/:workspaceId/github/architecture/jobs/:jobId/process", requireAuth, workspaceContext, postConnectedRepoAtlasStep);
router.post("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/export", requireAuth, workspaceContext, postRepositoryContextExport);
router.get("/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links", requireAuth, workspaceContext, getRepositoryTaskCodeLinks);
router.put("/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links", requireAuth, workspaceContext, putRepositoryTaskCodeLinks);
router.get("/workspaces/:workspaceId/github/architecture/jobs/:jobId", requireAuth, workspaceContext, getRepoAtlasJobStatus);
router.get("/github/public/:owner/:name/architecture", getPublicRepoAtlas);
router.post("/github/public/:owner/:name/architecture/generate", rateLimit({ scope: "public-architecture-generate", limit: 10, windowMs: 60 * 60 * 1000 }), postPublicRepoAtlas);
router.post("/github/public/architecture/jobs/:jobId/process", rateLimit({ scope: "public-architecture-process", limit: 30, windowMs: 60 * 60 * 1000 }), postPublicRepoAtlasStep);
router.get("/github/public/:owner/:name/issues/:issueNumber", rateLimit({ scope: "public-issue-context", limit: 60, windowMs: 60_000 }), getPublicIssue);
export default router;
