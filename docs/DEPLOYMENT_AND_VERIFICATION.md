# GitCollab — Deployment & Verification Guide

## 1. Deployment Topology

- **Frontend (Vercel `gitcollab`):**
  - Root Directory: `client`
  - Framework: `Vite` (`npm run build` → `dist/`)
  - SPA Rewrite: `client/vercel.json` (`/(.*) -> /index.html`) so deep links like `/facebook/react` and `/facebook/react/issues/42` work on hard refresh.
  - Env Var: `VITE_API_BASE_URL=https://collabspace-api-9p7g.onrender.com`
- **Backend (Render):**
  - Root Directory: `server`
  - Build: `npm ci && npx prisma generate && npm run build`
  - Start: `npm run db:migrate:deploy && npm start` (or `npm run start:demo` to supervise API + workers)
  - Health Check: `/health/ready`
  - Key Env Vars: `NODE_ENV=production`, `TRUST_PROXY=true`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `CLIENT_ORIGIN`, `APP_BASE_URL`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_WEBHOOK_SECRET`, optional `GITHUB_FALLBACK_TOKEN` and `GEMINI_API_KEY` for the separate AI analysis feature.
  - Architecture AI (Render server only): `ARCHITECTURE_AI_PROVIDER=deepseek`, `ARCHITECTURE_AI_MODEL=deepseek-flash`, and secret `ARCHITECTURE_AI_API_KEY`. Do not set these on Vercel or expose the API key to the client. Missing the key leaves deterministic static Architecture available; DeepSeek provider failures are retried by the existing worker.

## GitHub-only authentication

GitHub OAuth uses the existing `GITHUB_OAUTH_REDIRECT_URI` callback and one-use, expiring server-side OAuth state. The callback posts its result only to the configured client origin, and the popup checks the API origin before accepting the result. A signed-in user can connect GitHub through the account menu. If an unlinked legacy account matches a verified GitHub email, the attempt stops with an administrator-assisted resolution message. GitHub identities are never attached from email matching alone, and legacy user data is preserved. Keep the existing integration encryption key unchanged.

## 2. Verification Checklist

- [ ] `GET /` loads GitCollab homepage without redirecting to `/login` or `/onboarding`.
- [ ] `GET /facebook/react` loads Architecture without signing in.
- [ ] `GET /facebook/react/issues/1` loads public Context without signing in.
- [ ] `GET /issues` and `GET /profile` offer **Continue with GitHub** when unauthenticated, and load personalized data after GitHub OAuth.
- [ ] `GET /health/ready` returns `200 OK` on Render.
