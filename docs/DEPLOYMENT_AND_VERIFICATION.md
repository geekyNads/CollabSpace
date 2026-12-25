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
  - Key Env Vars: `NODE_ENV=production`, `TRUST_PROXY=true`, `DATABASE_URL` (Neon), `REDIS_URL` (Upstash `rediss://`), `JWT_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `CLIENT_ORIGIN`, `APP_BASE_URL`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_WEBHOOK_SECRET`, optional `GITHUB_FALLBACK_TOKEN` & `GEMINI_API_KEY`.

## 2. Verification Checklist

- [ ] `GET /` loads GitCollab homepage without redirecting to `/login` or `/onboarding`.
- [ ] `GET /facebook/react` loads Architecture without signing in.
- [ ] `GET /facebook/react/issues/1` loads public Context without signing in.
- [ ] `GET /issues` and `GET /profile` prompt for **Connect GitHub** when unauthenticated, and load personalized data after GitHub OAuth.
- [ ] `GET /health/ready` returns `200 OK` on Render.
