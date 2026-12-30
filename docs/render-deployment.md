# Render deployment

The root `render.yaml` is the source of truth for the Render Blueprint. It currently declares a Docker web service, PostgreSQL, and Redis Key Value in Singapore. The web service builds the client and API into one image. This document describes the repository configuration; check the Render dashboard for the actual deployed state and current service limits.

## Create or update the Blueprint

1. Push a branch that contains `render.yaml` to the GitHub repository.
2. In Render, create a Blueprint from `piyusshhjangid/CollabSpace` or update the existing Blueprint.
3. Review the services and plan selections shown by Render before applying them. The file currently declares a `free` web service, `free` database, and `free` Key Value service; availability, limits, and pricing may change.
4. Wait for the web service to finish building and check `/health/ready`.
5. Open the service's Render URL. The client and API are served from that origin.

The image applies database migrations before starting `npm run start` (the API only). For the local/demo topology, `npm run start:demo` runs `server/scripts/run-web-and-workers.mjs`, which supervises these five processes in one service:

| Process | Entry point | Purpose |
| --- | --- | --- |
| API | `dist/index.js` | HTTP API and client assets |
| GitHub worker | `dist/workers/github-events.worker.js` | GitHub event jobs |
| Recovery worker | `dist/workers/recovery.worker.js` | Recovery jobs |
| Integration worker | `dist/workers/integration-sync.worker.js` | Provider synchronization jobs |
| RepoAtlas worker | `dist/workers/repo-atlas.worker.js` | Legacy Redis-backed RepoAtlas jobs |

The supervisor starts each process with the same environment and stops the group if any child exits. The Render Dockerfile currently starts only the API after migrations; it does not invoke the demo supervisor. The workers can instead be run individually with `npm run start:github-worker`, `npm run start:recovery-worker`, `npm run start:integration-worker`, and `npm run start:repo-atlas-worker`. These scripts and `start:demo` are defined in `server/package.json`.

## Configure GitHub

The Blueprint does not create a GitHub OAuth App or webhook. In Render, configure `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, and `GITHUB_WEBHOOK_SECRET` for the web service. Set the OAuth callback URL to the deployed service URL followed by `/auth/github/callback`, and use the same value for `GITHUB_OAUTH_REDIRECT_URI`.

The Blueprint generates `JWT_SECRET` and `INTEGRATION_ENCRYPTION_KEY`. Keep the encryption key stable when updating the service: replacing it can make previously stored provider credentials unreadable. Configure external provider OAuth credentials only when those integrations are needed.

## Service behavior and limits

- The health check is `/health/ready` and checks PostgreSQL readiness.
- PostgreSQL is the durable source of application data and jobs.
- Redis Key Value is configured with `persistenceMode: off`; Redis data can be lost on restart. GitHub events, integration sync, and legacy RepoAtlas jobs use Redis-backed queues, so treat queued work as transient. Keep `REDIS_URL` configured when running those workers. New RepoAtlas generation jobs are persisted and advanced by API requests; they do not require the RepoAtlas worker.
- The web service may sleep or restart according to its selected Render plan. Background workers in the same service pause with it.
- The Blueprint does not configure SMTP. Invitation email processing requires a separately configured SMTP environment and worker profile.
- RepoAtlas works with deterministic static analysis. DeepSeek descriptions require `ARCHITECTURE_AI_API_KEY`; project analysis and knowledge embeddings use their separate Gemini settings.

Before sharing a deployment, complete the [deployment verification checklist](DEPLOYMENT_AND_VERIFICATION.md). Review the current Render dashboard and provider documentation for plan-specific behavior; do not rely on fixed pricing or wake-up estimates in repository docs.
