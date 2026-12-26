import { z } from "zod";

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export type RefreshTokenBody = z.infer<typeof RefreshTokenSchema>;

export const GithubOAuthStartSchema = z.object({
  intent: z.enum(["LOGIN", "LINK"]),
});

export type GithubOAuthStartBody = z.infer<typeof GithubOAuthStartSchema>;
