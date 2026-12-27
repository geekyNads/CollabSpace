import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  getDiscoveryIssues,
  getContributorProfile,
  getContributionProgress,
  putContributorProfile,
  postContributorProfileSync,
  getIssueDetail,
  getSavedIssues,
  postSaveIssue,
  deleteSaveIssue,
  postIssueFeedback,
} from "../controllers/github-discovery.controller.js";

const router = Router();

router.get("/github/discovery/issues", requireAuth, getDiscoveryIssues);
router.get("/github/discovery/profile", requireAuth, getContributorProfile);
router.put("/github/discovery/profile", requireAuth, putContributorProfile);
router.post("/github/discovery/profile/sync", requireAuth, postContributorProfileSync);
router.get("/github/discovery/progress", requireAuth, getContributionProgress);
router.get("/github/discovery/issues/:owner/:repo/:number", requireAuth, getIssueDetail);
router.get("/github/discovery/saved", requireAuth, getSavedIssues);
router.post("/github/discovery/saved", requireAuth, postSaveIssue);
router.delete("/github/discovery/saved/:issueKey", requireAuth, deleteSaveIssue);
router.post("/github/discovery/feedback", requireAuth, postIssueFeedback);

export default router;
