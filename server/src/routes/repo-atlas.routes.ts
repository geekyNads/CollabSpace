import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { workspaceContext } from "../middleware/workspaceContext.js";
import { getConnectedRepoAtlas, getPublicRepoAtlas, getRepoAtlasJobStatus, getRepositoryTaskCodeLinks, postConnectedRepoAtlas, postPublicRepoAtlas, postRepositoryContextExport, putRepositoryTaskCodeLinks } from "../controllers/repo-atlas.controller.js";

const router = Router();
router.get("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture", requireAuth, workspaceContext, getConnectedRepoAtlas);
router.post("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/generate", requireAuth, workspaceContext, postConnectedRepoAtlas);
router.post("/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/export", requireAuth, workspaceContext, postRepositoryContextExport);
router.get("/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links", requireAuth, workspaceContext, getRepositoryTaskCodeLinks);
router.put("/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links", requireAuth, workspaceContext, putRepositoryTaskCodeLinks);
router.get("/workspaces/:workspaceId/github/architecture/jobs/:jobId", requireAuth, workspaceContext, getRepoAtlasJobStatus);
router.get("/github/public/:owner/:name/architecture", requireAuth, getPublicRepoAtlas);
router.post("/github/public/:owner/:name/architecture/generate", requireAuth, postPublicRepoAtlas);
export default router;
