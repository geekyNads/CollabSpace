import type { RequestHandler } from "express";
import type { ApiResponse } from "../types/apiResponse.js";
import {
  refreshAccessToken,
  logoutUser,
} from "../services/auth.service.js";
import type { RefreshTokenBody } from "../schemas/auth.schema.js";
import { createGithubAuthorizationUrl, completeGithubAuthorization, disconnectGithubAccount, getLinkedGithubAccount } from "../services/github-oauth.service.js";

export const refresh: RequestHandler<
  {},
  any,
  RefreshTokenBody
> = async (req, res) => {
  const { refreshToken } = req.body;

  const result = await refreshAccessToken(refreshToken);

  const response: ApiResponse<typeof result> = {
    success: true,
    message: "Access token refreshed",
    data: result,
  };

  res.json(response);
};

export const logout: RequestHandler<
  {},
  any,
  RefreshTokenBody
> = async (req, res) => {
  const { refreshToken } = req.body;

  await logoutUser(refreshToken);

  const response: ApiResponse<null> = {
    success: true,
    message: "Logged out successfully",
    data: null,
  };

  res.json(response);
};

export const startGithubAuthorization: RequestHandler = async (req, res) => {
  const intent = req.body?.intent === "LINK" ? "LINK" : "LOGIN";
  const authorizationUrl = await createGithubAuthorizationUrl(intent, intent === "LINK" ? req.user?.id : undefined);
  res.json({ authorizationUrl });
};

function callbackPage(payload: unknown) {
  const clientOrigin = (process.env.CLIENT_ORIGIN || process.env.APP_BASE_URL || "http://localhost:5173").split(",")[0]!.trim();
  const targetOrigin = new URL(clientOrigin).origin;
  const safePayload = JSON.stringify(payload).replaceAll("<", "\\u003c");
  const safeTarget = JSON.stringify(targetOrigin);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>GitHub authorization</title><body style="font-family:system-ui,sans-serif;background:#f6f7fb;color:#172033;display:grid;place-items:center;min-height:90vh"><main style="max-width:420px;padding:32px;background:white;border:1px solid #e5e7eb;border-radius:16px"><h1 style="font-size:20px">Returning to CollabSpace…</h1><p>You can close this window if it does not close automatically.</p></main><script>const payload=${safePayload};if(window.opener){window.opener.postMessage(payload,${safeTarget});window.close();}</script></body></html>`;
}

export const githubAuthorizationCallback: RequestHandler = async (req, res) => {
  let payload: unknown;
  const providerError = typeof req.query.error === "string" ? req.query.error : "";
  if (providerError) {
    payload = { type: "COLLABSPACE_GITHUB_OAUTH_RESULT", error: "GitHub authorization was cancelled." };
  } else {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    try {
      const result = await completeGithubAuthorization(code, state);
      payload = { type: "COLLABSPACE_GITHUB_OAUTH_RESULT", ...result };
    } catch (error) {
      payload = {
        type: "COLLABSPACE_GITHUB_OAUTH_RESULT",
        error: error instanceof Error ? error.message : "GitHub authorization failed.",
        ...(error && typeof error === "object" && "code" in error && typeof error.code === "string" ? { code: error.code } : {}),
      };
    }
  }
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  res.type("html").send(callbackPage(payload));
};

export const getGithubAccount: RequestHandler = async (req, res) => {
  res.json({ account: await getLinkedGithubAccount(req.user!.id) });
};

export const removeGithubAccount: RequestHandler = async (req, res) => {
  await disconnectGithubAccount(req.user!.id);
  res.json({ success: true });
};
