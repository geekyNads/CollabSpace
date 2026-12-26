import { apiFetch } from "../lib/api";
import type { BackendApiResponse, RefreshResult } from "../types/auth";

export async function refreshSession(refreshToken: string): Promise<RefreshResult> {
  const response = await apiFetch<BackendApiResponse<RefreshResult>>("/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });

  if (!response.data) {
    throw new Error(response.message || "Failed to refresh session");
  }

  return response.data;
}

export async function logout(refreshToken?: string | null): Promise<void> {
  if (refreshToken) {
    try {
      await apiFetch<BackendApiResponse<null>>("/auth/logout", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // Even if network or token invalidation fails on server, client session should clear
    }
  }
}

export type GithubOAuthIntent = "LOGIN" | "LINK";

export async function startGithubOAuth(intent: GithubOAuthIntent): Promise<string> {
  const response = await apiFetch<{ authorizationUrl: string }>("/auth/github/start", {
    method: "POST",
    body: JSON.stringify({ intent }),
  });
  if (!response.authorizationUrl) {
    throw new Error("GitHub sign-in could not be started.");
  }
  return response.authorizationUrl;
}

export async function getGithubAccount(): Promise<{ github_username: string; github_avatar_url: string | null; github_profile_url: string | null; scopes: string[]; connected_at: string } | null> {
  const response = await apiFetch<{ account: { github_username: string; github_avatar_url: string | null; github_profile_url: string | null; scopes: string[]; connected_at: string } | null }>("/auth/github/account");
  return response.account;
}

export async function disconnectGithubAccount(): Promise<void> {
  await apiFetch<{ success: boolean }>("/auth/github/account", { method: "DELETE" });
}
