# Deployment and verification

This guide describes the deployment files in this repository. It does not confirm that a particular hosting account or live deployment is configured.

- **Frontend (Vercel `gitcollab`):** root directory `client`, Vite build output `dist/`, and the SPA rewrite in `client/vercel.json`. Keep `VITE_API_BASE_URL` pointed at the existing API URL.
- **API (Render Free, Ohio):** root directory `server`, `server/Dockerfile`, start command `npm run db:migrate:deploy && npm run start`, health check `/health/ready`. Architecture jobs run as bounded API requests and require no Redis or background worker.
- The zero-cost Architecture path needs `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_EMBEDDING_MODEL` on the server. Keep the Gemini key off Vercel. With no Redis, rate limits are process-local and realtime delivery is single-instance.
- `start:demo` and the dedicated worker commands remain available for local use and legacy Redis jobs. GitHub event, integration sync, recovery, and optional notification workers are separate features; running them in production needs additional worker/queue infrastructure and is outside the zero-cost Architecture topology.

### Deployment files

The root `render.yaml` describes a separate Blueprint configuration and is not the zero-cost Architecture deployment described above. Review its resource types and region before syncing it; it includes Redis and worker resources. `Dockerfile.render` and `npm run start:demo` supervise the API and Redis-backed workers together, so they are not required for PostgreSQL-backed Architecture processing.

### Local Docker Compose

`docker compose --profile app up --build` starts PostgreSQL, Redis, the API, the client, and the GitHub, recovery, integration-sync, and RepoAtlas workers as separate containers. Add `--profile email` only when SMTP is configured and invitation email processing is wanted.

## Environment configuration

Set values and secrets in the hosting provider, not in a Docker build argument or the client bundle. GitHub, integration, and AI settings are required only for the corresponding features.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Session token signing secret |
| `CLIENT_ORIGIN` | Allowed browser origin; Render's Blueprint points this to its web service URL |
| `APP_BASE_URL` | Public app URL used in links |
| `GITHUB_OAUTH_CLIENT_ID` | GitHub OAuth App client ID |
| `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App secret |
| `GITHUB_OAUTH_REDIRECT_URI` | OAuth callback URL, ending in `/auth/github/callback` |
| `GITHUB_WEBHOOK_SECRET` | Signature verification for GitHub webhooks |
| `INTEGRATION_ENCRYPTION_KEY` | Encryption key for stored provider credentials; retain it across deploys |

The Render Blueprint generates `JWT_SECRET` and `INTEGRATION_ENCRYPTION_KEY`. Add GitHub OAuth and webhook values in Render after creating the services. Set the OAuth App callback URL to the deployed API's `/auth/github/callback` endpoint. The Render web service serves both the client and API from the same origin.

Project Analysis, Architecture enhancement, and knowledge embeddings use the centralized Gemini service. Configure `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_EMBEDDING_MODEL` on the server. Never expose the Gemini key to Vercel or the browser. Architecture itself does not require Redis or a worker; unrelated queue features still do.

Provider integrations and email notifications need their own OAuth or SMTP configuration. Missing optional credentials should leave those integrations unavailable; do not use production credentials in local development.

## Verification checklist

After deployment, confirm:

- [ ] `/` loads the GitCollab home page.
- [ ] A public route such as `/facebook/react` loads on a fresh navigation and browser refresh.
- [ ] A public issue route such as `/facebook/react/issues/1` loads its issue context.
- [ ] `/context` opens the issue context lookup.
- [ ] `/issues` and `/profile` show the GitHub sign-in path when signed out.
- [ ] GitHub OAuth completes and returns to the configured client origin.
- [ ] `/health/ready` returns `200` when PostgreSQL is ready.
- [ ] API logs show readiness and no secret values.
- [ ] If Redis-backed features are enabled, confirm their separate workers and Redis connection are healthy.
- [ ] Architecture generation succeeds for a public repository and the resulting snapshot identifies its commit.
- [ ] GitHub webhook deliveries are accepted only with the configured signature and do not create duplicate activity when redelivered.

For a focused local check, follow [the testing guide](testing.md). For RepoAtlas API access, AI fallback, and generation limits, see [repository architecture](repository-architecture.md).
