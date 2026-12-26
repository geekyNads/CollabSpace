import { Router } from "express";
import { refresh, logout, startGithubAuthorization, githubAuthorizationCallback, getGithubAccount, removeGithubAccount } from "../controllers/auth.controller.js";
import { validateBody } from "../middleware/validateBody.js";
import { RefreshTokenSchema, GithubOAuthStartSchema } from "../schemas/auth.schema.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();

router.post("/github/start", rateLimit({ scope: "github-oauth", limit: 10 }), validateBody(GithubOAuthStartSchema), (req, res, next) => {
  if (req.body.intent === "LINK") return requireAuth(req, res, next);
  next();
}, startGithubAuthorization);
router.get("/github/callback", rateLimit({ scope: "github-oauth-callback", limit: 30 }), githubAuthorizationCallback);
router.get("/github/account", requireAuth, getGithubAccount);
router.delete("/github/account", requireAuth, removeGithubAccount);
router.post(
  "/refresh",
  validateBody(RefreshTokenSchema),
  refresh,
);
router.post(
  "/logout",
  validateBody(RefreshTokenSchema),
  logout,
);

export default router;
