<div align="center">

# ✦ CollabSpace

### Where team delivery meets open-source contribution

Plan the work. Connect the repo. Help people contribute.

[![Build and lint](https://github.com/piyusshhjangid/CollabSpace/actions/workflows/ci.yml/badge.svg)](https://github.com/piyusshhjangid/CollabSpace/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-6C5CE7.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/piyusshhjangid/CollabSpace?style=flat&color=F4B942)](https://github.com/piyusshhjangid/CollabSpace/stargazers)

**CollabSpace** brings project planning and GitHub contribution workflows into one place. Teams organize delivery around projects, tasks, outcomes, and dependencies. Maintainers connect repositories, welcome contributors, and help them find meaningful work.

[Get started](#-get-started) · [Explore features](#-what-you-can-do) · [Contribute](#-contributing)

</div>

---

## Contents

- [What you can do](#-what-you-can-do)
- [How it works](#-how-it-works)
- [Technology](#-technology)
- [Get started](#-get-started)
- [Connect GitHub](#-connect-github)
- [Test and build](#-test-and-build)
- [Deploy](#-deploy)
- [Documentation](#-documentation)
- [Contributing](#-contributing)

## ✨ What you can do

| Plan delivery | Build in the open |
| --- | --- |
| Organize workspaces, projects, tasks, outcomes, and milestones. | Connect GitHub repositories and sync issues, pull requests, reviews, and activity. |
| Map task dependencies and inspect the execution graph and critical path. | Invite contributors with repository-specific codes and review task claims. |
| Review delivery health, schedule estimates, risks, and project evidence. | Discover issues to work on, save them, and track contribution progress. |
| Explore a commit-pinned RepoAtlas architecture map with verified local imports. | Inspect module source links and suggested issue areas without requiring an AI key. |
| Run what-if scenarios without changing live project tasks. | Follow contributors, repository activity, and in-app notifications. |

Optional capabilities include evidence-grounded analysis, workspace knowledge search, and Jira, Linear, GitLab, and Slack integrations. Provider credentials are needed to enable external services.

## 🔄 How it works

### Repository contribution flow

1. A maintainer connects a repository they can access.
2. They create a scoped invite code for its CollabSpace community.
3. A contributor joins, discovers open issues, and requests to work on one.
4. The maintainer reviews the request; approved assignment is synchronized with GitHub when permitted.
5. Pull requests, reviews, and repository activity appear as work progresses.

CollabSpace repository membership is distinct from GitHub permissions. Joining the community does not grant push access to the GitHub repository.

### Project delivery flow

Teams create tasks and group them under outcomes and milestones. Dependencies can be explored in the execution graph; delivery views summarize project state and observed evidence. Simulations are read-only. Recovery actions require a different workspace member's approval and a fresh state check before changes are applied.

Analysis roles are deterministic and bounded. They do not run arbitrary tools or autonomously modify project data. Knowledge search returns source passages rather than generated answers.

### Repository architecture maps

Open a connected repository and choose **Architecture map** to generate a source-grounded view of its code modules. Static analysis is the default and works without Gemini. When `GEMINI_API_KEY` is configured, Gemini can refine the overview and module descriptions; it cannot add graph nodes, edges, or file paths. Snapshots are pinned to the Git commit analyzed. The RepoAtlas worker uses Redis/BullMQ, and push webhooks request a refresh. Authenticated users can also map public GitHub repositories without being repository members. See [RepoAtlas architecture and operations](docs/repository-architecture.md).

## 🧭 Architecture

```text
┌──────────────────┐       ┌──────────────────────────┐
│ React + TypeScript│ ────▶ │ Express API              │
└──────────────────┘       │ Routes → Services        │
                           │         → Repositories    │
                           └────────────┬─────────────┘
                                        │
                    ┌───────────────────┴─────────────────┐
                    ▼                                     ▼
             ┌──────────────┐                     ┌─────────────┐
             │ PostgreSQL   │                     │ Redis       │
             │ durable data │                     │ queues/live│
             └──────────────┘                     └─────────────┘
                    │
                    └──── GitHub and optional providers
```

PostgreSQL and Prisma hold durable application state. Socket.IO carries authenticated workspace updates; Redis enables shared delivery and background queues. GitHub webhook deliveries are verified and deduplicated before worker processing. Without Redis, the API can fall back to single-instance realtime delivery; queued GitHub processing requires Redis.

## 🧰 Technology

| Area | Tools |
| --- | --- |
| Client | React, TypeScript, Vite, Tailwind CSS, React Router |
| Server | Node.js, Express, TypeScript, Zod |
| Data | PostgreSQL, Prisma |
| Realtime and jobs | Socket.IO, Redis, BullMQ |
| Quality | Vitest, Playwright, ESLint, GitHub Actions |
| Optional services | Gemini, Jira, Linear, GitLab, Slack |

## 🚀 Get started

### Requirements

- Node.js and npm
- PostgreSQL
- Redis for GitHub background processing and shared realtime delivery
- Git

### 1. Clone and install the server

```powershell
git clone https://github.com/piyusshhjangid/CollabSpace.git
cd CollabSpace
cd server
npm ci
Copy-Item .env.example .env
```

Edit `server/.env`: set `DATABASE_URL` for your local PostgreSQL database and replace `JWT_SECRET` with a long random value. Keep real secrets out of Git.

### 2. Migrate the database and start the API

From the `server` folder:

```powershell
npx prisma generate
npx prisma migrate deploy
npm run dev
```

The API listens on port `5000` by default. Check `http://localhost:5000/health/ready` to confirm database readiness.

### 3. Start the client

Open another terminal at the repository root:

```powershell
cd client
npm ci
npm run dev
```

Open the local URL printed by Vite. The development client proxies API and authentication requests to the server.

### Troubleshooting PostgreSQL

If the server reports a database authentication error, verify the database, username, password, host, and port in `DATABASE_URL`. URL-encode reserved characters in the password. Apply schema changes with `npx prisma migrate deploy`; use versioned migrations in shared environments instead of `prisma db push`.

## 🐙 Connect GitHub

GitHub sign-in and repository sync require a GitHub OAuth App. Set `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_REDIRECT_URI` in `server/.env`. For local development, the callback is usually:

```text
http://localhost:5000/auth/github/callback
```

Webhook updates require a public HTTPS URL and `GITHUB_WEBHOOK_SECRET`. GitHub cannot deliver webhooks to `localhost`, so local development needs an HTTPS tunnel. Set up the GitHub event worker with Redis:

```powershell
cd server
npm run worker:github
```

RepoAtlas generation also needs Redis. Start its worker in a separate server terminal with `npm run worker:repo-atlas`; `npm run start:demo` starts it together with the API and other workers. Set `REDIS_URL` in the server environment. Gemini is optional: set `GEMINI_API_KEY` to enhance static module descriptions.

See [the GitHub guide](docs/github-platform-and-discovery.md) for event subscriptions, contributor access, and sync behavior. Optional provider variables are listed in [server/.env.example](server/.env.example).

## 🧪 Test and build

Server commands, from `server`:

```powershell
npm run test:unit
npm run test:integration
npm run build
```

Client commands, from `client`:

```powershell
npm test
npm run lint
npm run build
```

Integration tests use a disposable local PostgreSQL database. The [testing guide](docs/testing.md) explains safe database setup and the optional Playwright smoke journey. GitHub Actions runs database migrations, server tests and build, client tests/lint/build, and the production image build.

## ☁️ Deploy

The repository includes Docker Compose support and a Render Blueprint for a limited demo deployment. Configure database and Redis URLs, persistent secrets, OAuth callbacks, and webhook URLs through the hosting provider. Review the [release operations](docs/release-operations.md) and [Render deployment](docs/render-deployment.md) guides before sharing a deployment; the demo topology has hosting limits and may sleep while idle.

## 📚 Documentation

| Guide | Covers |
| --- | --- |
| [GitHub collaboration](docs/github-platform-and-discovery.md) | Repository setup, contributor access, issue discovery, and webhook sync |
| [Permissions](docs/permissions.md) | Workspace roles and repository-level isolation |
| [Execution intelligence](docs/execution-intelligence.md) | Insights, scenarios, and recovery approvals |
| [Delivery intelligence](docs/delivery-intelligence.md) | Evidence, forecasts, GitHub events, and grounded analysis |
| [Knowledge and integrations](docs/knowledge-and-integrations.md) | Search, OAuth providers, and background sync |
| [Realtime execution](docs/realtime-execution.md) | Workspace rooms, event ordering, and recovery after reconnect |
| [Architecture decisions](docs/architecture-decisions.md) | Design decisions and tradeoffs |
| [Scale and reliability](docs/scale-and-reliability.md) | Failure behavior, operational limits, and release checks |
| [Testing](docs/testing.md) | Unit, API, browser, and manual integration checks |
| [Release operations](docs/release-operations.md) | Docker and production checklist |
| [Render deployment](docs/render-deployment.md) | Demo Blueprint setup and limits |

The Prisma schema and migrations in `server/prisma` are the source of truth for database structure. Documentation describes selected product workflows and may not list every API route.

## 🤝 Contributing

Contributions, bug reports, and thoughtful feedback are welcome.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
2. Browse [open tasks and issues](https://github.com/piyusshhjangid/CollabSpace/issues) and check the acceptance criteria before starting larger work.
3. Open a focused pull request with a clear summary and verification notes.

For security reports, follow [SECURITY.md](SECURITY.md). The project is licensed under the [MIT License](LICENSE).
