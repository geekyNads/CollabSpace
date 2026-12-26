import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: { updateMany: vi.fn(), findUnique: vi.fn() },
  users: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  accounts: { upsert: vi.fn() },
  issueUserSession: vi.fn(),
}));

vi.mock("../../src/db/prisma.js", () => ({ prisma: { github_oauth_states: mocks.state, users: mocks.users, github_accounts: mocks.accounts } }));
vi.mock("../../src/lib/integration-crypto.js", () => ({ encryptIntegrationCredentials: () => "encrypted-token", decryptIntegrationCredentials: () => ({ accessToken: "token" }) }));
vi.mock("../../src/services/auth.service.js", () => ({ issueUserSession: mocks.issueUserSession }));

const { completeGithubAuthorization } = await import("../../src/services/github-oauth.service.js");

const existingUser = { id: "user-original", name: "Existing User", email: "user@example.com", github_user_id: null };
let stateRow: { state_hash: string; user_id: string | null; intent: string; expires_at: Date; consumed_at: Date | null; created_at: Date };

function mockGithubResponses() {
  const githubUser = { id: 456, login: "existing-dev", name: "Existing User", avatar_url: "https://avatars.example/456", html_url: "https://github.com/existing-dev" };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("login/oauth/access_token")) return new Response(JSON.stringify({ access_token: "github-access-token", scope: "read:user,user:email,public_repo" }), { status: 200 });
    if (url.endsWith("/user/emails")) return new Response(JSON.stringify([{ email: "user@example.com", primary: true, verified: true }]), { status: 200 });
    return new Response(JSON.stringify(githubUser), { status: 200 });
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("GITHUB_OAUTH_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "test-secret");
  vi.stubEnv("GITHUB_OAUTH_REDIRECT_URI", "https://api.example/auth/github/callback");
  vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "test-encryption-key-that-is-long-enough");
  stateRow = { state_hash: "state-hash", user_id: null, intent: "LOGIN", expires_at: new Date(Date.now() + 60_000), consumed_at: null, created_at: new Date() };
  mocks.state.updateMany.mockResolvedValue({ count: 1 });
  mocks.state.findUnique.mockImplementation(async () => stateRow);
  mocks.users.update.mockResolvedValue(existingUser);
  mocks.accounts.upsert.mockResolvedValue({});
  mockGithubResponses();
});

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("GitHub OAuth account preservation", () => {
  it("requires existing-account verification instead of linking from a matching email", async () => {
    mocks.users.findUnique.mockImplementation(async (args: { where: Record<string, unknown> }) => {
      if ("github_user_id" in args.where) return null;
      return existingUser;
    });

    await expect(completeGithubAuthorization("oauth-code", "one-time-state")).rejects.toMatchObject({
      status: 409,
      code: "GITHUB_ACCOUNT_ADMIN_RESOLUTION_REQUIRED",
      message: expect.stringContaining("administrator-assisted resolution"),
    });
    expect(mocks.users.create).not.toHaveBeenCalled();
    expect(mocks.users.update).not.toHaveBeenCalled();
    expect(mocks.accounts.upsert).not.toHaveBeenCalled();
  });

  it("links a GitHub identity to the verified account ID without creating a replacement user", async () => {
    stateRow = { ...stateRow, intent: "LINK", user_id: existingUser.id };
    mocks.users.findUnique
      .mockResolvedValueOnce(existingUser)
      .mockResolvedValueOnce(null);
    mocks.users.update.mockResolvedValue({ ...existingUser, github_user_id: 456n });

    const result = await completeGithubAuthorization("oauth-code", "one-time-state");

    expect(result).toMatchObject({ intent: "LINK", connected: true, username: "existing-dev" });
    expect(mocks.users.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: existingUser.id } }));
    expect(mocks.users.create).not.toHaveBeenCalled();
    expect(mocks.accounts.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: existingUser.id } }));
  });

  it("restores an already linked account by stable GitHub ID", async () => {
    mocks.users.findUnique.mockResolvedValue({ ...existingUser, github_user_id: 456n });
    mocks.users.update.mockResolvedValue({ ...existingUser, github_user_id: 456n });
    mocks.issueUserSession.mockResolvedValue({ accessToken: "access", refreshToken: "refresh", user: { id: existingUser.id, name: existingUser.name, email: existingUser.email } });

    const result = await completeGithubAuthorization("oauth-code", "one-time-state");

    expect(result).toMatchObject({ intent: "LOGIN", session: { user: { id: existingUser.id } } });
    expect(mocks.users.create).not.toHaveBeenCalled();
    expect(mocks.issueUserSession).toHaveBeenCalledWith(expect.objectContaining({ id: existingUser.id }), "AUTH_GITHUB_LOGIN");
  });

  it("creates and signs in a new GitHub identity", async () => {
    mocks.users.findUnique.mockResolvedValue(null);
    mocks.users.create.mockResolvedValue({ id: "user-new", name: "New Developer", email: "user@example.com" });
    mocks.issueUserSession.mockResolvedValue({ accessToken: "access", refreshToken: "refresh", user: { id: "user-new", name: "New Developer", email: "user@example.com" } });

    const result = await completeGithubAuthorization("oauth-code", "one-time-state");

    expect(result).toMatchObject({ intent: "LOGIN", session: { user: { id: "user-new" } } });
    expect(mocks.users.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ github_user_id: 456n, email: "user@example.com" }) }));
    expect(mocks.accounts.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { user_id: "user-new" } }));
  });

  it("does not take over a GitHub identity already linked to another account", async () => {
    stateRow = { ...stateRow, intent: "LINK", user_id: existingUser.id };
    mocks.users.findUnique.mockResolvedValueOnce(existingUser).mockResolvedValueOnce({ id: "different-user" });

    await expect(completeGithubAuthorization("oauth-code", "one-time-state")).rejects.toMatchObject({ status: 409 });
    expect(mocks.users.update).not.toHaveBeenCalled();
    expect(mocks.accounts.upsert).not.toHaveBeenCalled();
  });

  it("rejects a consumed or expired OAuth state before contacting GitHub", async () => {
    mocks.state.updateMany.mockResolvedValue({ count: 0 });
    await expect(completeGithubAuthorization("oauth-code", "expired-state")).rejects.toMatchObject({ status: 400 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
