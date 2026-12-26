import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { prisma } from "../db/prisma.js";
import { decryptIntegrationCredentials, encryptIntegrationCredentials } from "../lib/integration-crypto.js";
import { badRequest, conflict, notFound, serviceUnavailable, unauthorized } from "../lib/AppError.js";
import { issueUserSession } from "./auth.service.js";

type GithubUser = { id: number; login: string; name: string | null; avatar_url: string; html_url: string };
type GithubEmail = { email: string; primary: boolean; verified: boolean };
type OAuthState = { state_hash: string; user_id: string | null; intent: string; expires_at: Date; consumed_at: Date | null; created_at: Date };

const githubHeaders = (token?: string) => ({
  accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "CollabSpace",
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

function oauthConfig() {
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GITHUB_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) {
    throw serviceUnavailable("GitHub sign-in is not configured. Set GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET, and GITHUB_OAUTH_REDIRECT_URI.");
  }
  return { clientId, clientSecret, redirectUri };
}

export async function createGithubAuthorizationUrl(intent: "LOGIN" | "LINK", userId?: string) {
  const { clientId, redirectUri } = oauthConfig();
  if (intent === "LINK" && !userId) throw unauthorized("Sign in before connecting GitHub.");
  const rawState = randomBytes(32).toString("base64url");
  await prisma.github_oauth_states.create({ data: {
    state_hash: createHash("sha256").update(rawState).digest("hex"),
    intent,
    user_id: userId ?? null,
    expires_at: new Date(Date.now() + 10 * 60 * 1000),
  } });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "read:user user:email public_repo");
  url.searchParams.set("state", rawState);
  return url.toString();
}

async function fetchGithubJSON<T>(url: string, token?: string): Promise<T> {
  const response = await fetch(url, { headers: githubHeaders(token) });
  if (!response.ok) {
    if (response.status === 401) throw unauthorized("GitHub authorization expired. Reconnect your GitHub account.");
    throw serviceUnavailable(`GitHub request failed (${response.status}). Try again later.`);
  }
  return response.json() as Promise<T>;
}

async function fetchAccessToken(code: string) {
  const { clientId, clientSecret, redirectUri } = oauthConfig();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
  });
  if (!response.ok) throw serviceUnavailable("GitHub could not complete authorization. Please retry.");
  const result = await response.json() as { access_token?: string; scope?: string; error?: string };
  if (!result.access_token) throw unauthorized(result.error ? "GitHub authorization was denied." : "GitHub did not return an access token.");
  return { accessToken: result.access_token, scopes: result.scope?.split(",").map((scope) => scope.trim()).filter(Boolean) ?? [] };
}

async function storeGithubAccount(userId: string, githubUserId: bigint, accessToken: string, scopes: string[]) {
  const encrypted = encryptIntegrationCredentials({ accessToken });
  await prisma.github_accounts.upsert({
    where: { user_id: userId },
    create: { user_id: userId, github_user_id: githubUserId, access_token_encrypted: encrypted, scopes },
    update: { github_user_id: githubUserId, access_token_encrypted: encrypted, scopes, updated_at: new Date() },
  });
}

async function consumeOAuthState(rawState: string): Promise<OAuthState> {
  if (!rawState || rawState.length > 200) throw badRequest("GitHub authorization state is invalid.");
  const stateHash = createHash("sha256").update(rawState).digest("hex");
  const now = new Date();
  const consumed = await prisma.github_oauth_states.updateMany({
    where: { state_hash: stateHash, expires_at: { gt: now }, consumed_at: null },
    data: { consumed_at: now },
  });
  if (consumed.count !== 1) throw badRequest("GitHub authorization expired or was already used. Start again.");
  const state = await prisma.github_oauth_states.findUnique({ where: { state_hash: stateHash } });
  if (!state) throw badRequest("GitHub authorization state was not found.");
  return state;
}

async function saveUserIdentity(userId: string, githubUser: GithubUser, token: string, scopes: string[]) {
  const githubId = BigInt(githubUser.id);
  const user = await prisma.users.update({
    where: { id: userId },
    data: {
      github_user_id: githubId,
      github_username: githubUser.login,
      github_display_name: githubUser.name,
      github_avatar_url: githubUser.avatar_url,
      github_profile_url: githubUser.html_url,
    },
  });
  await storeGithubAccount(user.id, githubId, token, scopes);
  return user;
}

export async function completeGithubAuthorization(code: string, rawState: string) {
  if (!code || code.length > 2048) throw badRequest("GitHub authorization code is missing or invalid.");
  const state = await consumeOAuthState(rawState);
  const { accessToken, scopes } = await fetchAccessToken(code);
  const githubUser = await fetchGithubJSON<GithubUser>("https://api.github.com/user", accessToken);
  const githubId = BigInt(githubUser.id);

  if (state.intent === "LINK") {
    if (!state.user_id) throw badRequest("GitHub account-link request is invalid.");
    const [owner, linkedUser] = await Promise.all([
      prisma.users.findUnique({ where: { id: state.user_id } }),
      prisma.users.findUnique({ where: { github_user_id: githubId } }),
    ]);
    if (!owner) throw notFound("CollabSpace account not found.");
    if (linkedUser && linkedUser.id !== owner.id) throw conflict("This GitHub account is already linked to a different CollabSpace account.");
    await saveUserIdentity(owner.id, githubUser, accessToken, scopes);
    return { intent: "LINK" as const, connected: true, username: githubUser.login };
  }

  const existing = await prisma.users.findUnique({ where: { github_user_id: githubId } });
  if (existing) {
    const updated = await saveUserIdentity(existing.id, githubUser, accessToken, scopes);
    const session = await issueUserSession(updated, "AUTH_GITHUB_LOGIN");
    return { intent: "LOGIN" as const, session };
  }

  const emailRecords = await fetchGithubJSON<GithubEmail[]>("https://api.github.com/user/emails", accessToken);
  const verifiedPrimary = emailRecords.find((item) => item.primary && item.verified)?.email?.trim().toLowerCase();
  if (!verifiedPrimary) throw unauthorized("Add and verify a primary email in GitHub, then try again.");
  const emailOwner = await prisma.users.findUnique({ where: { email: verifiedPrimary } });
  if (emailOwner) throw conflict("An existing GitCollab account needs administrator-assisted resolution before GitHub can be connected. No account was linked.", "GITHUB_ACCOUNT_ADMIN_RESOLUTION_REQUIRED");

  const passwordHash = await bcrypt.hash(randomBytes(48).toString("base64url"), 12);
  const created = await prisma.users.create({
    data: {
      name: githubUser.name?.trim() || githubUser.login,
      email: verifiedPrimary,
      email_verified: true,
      password_hash: passwordHash,
      github_user_id: githubId,
      github_username: githubUser.login,
      github_display_name: githubUser.name,
      github_avatar_url: githubUser.avatar_url,
      github_profile_url: githubUser.html_url,
    },
  });
  await storeGithubAccount(created.id, githubId, accessToken, scopes);
  const session = await issueUserSession(created, "AUTH_GITHUB_LOGIN");
  return { intent: "LOGIN" as const, session };
}

export async function getLinkedGithubAccount(userId: string) {
  const account = await prisma.github_accounts.findUnique({ where: { user_id: userId }, select: { scopes: true, connected_at: true } });
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { github_username: true, github_avatar_url: true, github_profile_url: true } });
  if (!account || !user?.github_username) return null;
  return { ...user, scopes: account.scopes, connected_at: account.connected_at };
}

export async function getGithubAccessToken(userId: string) {
  const account = await prisma.github_accounts.findUnique({ where: { user_id: userId }, select: { access_token_encrypted: true } });
  if (!account) throw unauthorized("Connect your GitHub account first.");
  const credentials = decryptIntegrationCredentials<{ accessToken: string }>(account.access_token_encrypted);
  return credentials.accessToken;
}

export async function disconnectGithubAccount(userId: string) {
  const account = await prisma.github_accounts.findUnique({ where: { user_id: userId }, select: { access_token_encrypted: true } });
  if (!account) return;
  const user = await prisma.users.findUnique({ where: { id: userId }, select: { github_user_id: true } });
  const token = decryptIntegrationCredentials<{ accessToken: string }>(account.access_token_encrypted).accessToken;
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (clientId && clientSecret) {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const response = await fetch(`https://api.github.com/applications/${encodeURIComponent(clientId)}/grant`, {
      method: "DELETE",
      headers: { accept: "application/vnd.github+json", authorization: `Basic ${basic}`, "content-type": "application/json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "CollabSpace" },
      body: JSON.stringify({ access_token: token }),
    });
    if (!response.ok && response.status !== 404) throw serviceUnavailable("GitHub could not revoke access. Try again before disconnecting.");
  }
  await prisma.$transaction([
    prisma.github_accounts.delete({ where: { user_id: userId } }),
    prisma.users.update({ where: { id: userId }, data: { github_user_id: null, github_username: null, github_display_name: null, github_avatar_url: null, github_profile_url: null } }),
    ...(user?.github_user_id ? [prisma.github_contributors.updateMany({ where: { github_user_id: user.github_user_id, user_id: userId }, data: { user_id: null } })] : []),
  ]);
}
