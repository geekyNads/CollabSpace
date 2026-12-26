import { unauthorized } from "../lib/AppError.js";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import {
  createRefreshToken,
  findRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
} from "../repositories/refreshToken.repository.js";
import { writeAuditLog } from "./audit.service.js";

function generateRefreshToken() {
  return crypto.randomBytes(32).toString("hex");
}

export async function issueUserSession(user: { id: string; name: string; email: string | null }, action = "AUTH_GITHUB_LOGIN") {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) throw new Error("JWT_SECRET is not configured");
  const accessToken = jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: "15m" });
  const refreshToken = generateRefreshToken();
  const refreshTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await createRefreshToken(user.id, refreshToken, refreshTokenExpiresAt);
  await writeAuditLog({ actorId: user.id, action, targetType: "USER", targetId: user.id, metadata: { provider: action === "AUTH_GITHUB_LOGIN" ? "GITHUB" : undefined } });
  return { accessToken, refreshToken, user: { id: user.id, name: user.name, email: user.email ?? "" } };
}

export async function refreshAccessToken(
  refreshToken: string,
) {
  const jwtSecret = process.env.JWT_SECRET;

  if (!jwtSecret) {
    throw new Error(
      "JWT_SECRET is not configured",
    );
  }

  const nextRefreshToken = generateRefreshToken();

  const nextRefreshTokenExpiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  );

  const rotated = await rotateRefreshToken(
    refreshToken,
    nextRefreshToken,
    nextRefreshTokenExpiresAt,
  );

  if (!rotated) {
    throw unauthorized("Invalid refresh token");
  }

  const accessToken = jwt.sign(
    {
      sub: rotated.userId,
    },
    jwtSecret,
    {
      expiresIn: "15m",
    },
  );

  return {
    accessToken,
    refreshToken: nextRefreshToken,
  };
}

export async function logoutUser(
  refreshToken: string,
) {
  const storedToken =
    await findRefreshToken(refreshToken);

  if (!storedToken) {
    return;
  }

  if (storedToken.revoked_at) {
    return;
  }

  await revokeRefreshToken(refreshToken);

  await writeAuditLog({
    actorId: storedToken.user_id,
    action: "AUTH_LOGOUT",
    targetType: "USER",
    targetId: storedToken.user_id,
    metadata: {},
  });
}
