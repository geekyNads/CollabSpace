<div align="center">

# ✦ GitCollab

### Where team delivery meets open-source contribution

Plan the work. Connect the repo. Help people contribute.

[![Build and lint](https://github.com/piyusshhjangid/CollabSpace/actions/workflows/ci.yml/badge.svg)](https://github.com/piyusshhjangid/CollabSpace/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-6C5CE7.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/piyusshhjangid/CollabSpace?style=flat&color=F4B942)](https://github.com/piyusshhjangid/CollabSpace/stargazers)

**GitCollab** helps contributors understand a repository, find open issues, and prepare focused contributions. Public repository architecture and issue context are available without signing in; GitHub OAuth adds personalized issue discovery and profile features.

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

| Understand a codebase | Find contribution opportunities |
| --- | --- |
| Explore a commit-pinned architecture map for a public GitHub repository. | Search and browse GitHub issues with personalized matching after GitHub sign-in. |
| Follow verified source relationships and open files at the analyzed commit. | Save issues, set contribution preferences, and review your profile. |
| Export bounded source context for an issue to help prepare a contribution. | View issue details and grounded suggestions for relevant modules and files. |

The repository also retains workspace delivery, knowledge, and provider-integration services. They are backend capabilities and are not all exposed in GitCollab's current navigation. See the architecture and API guides before relying on a specific workflow.

## 🔄 How it works

### Repository contribution flow

1. A visitor opens a public repository's Architecture or Context page. On `/context`, select an example repository or issue to explore it without typing a URL or signing in.
2. GitCollab analyzes public source files and pins the map to a specific commit.
3. The visitor opens an issue to see its details and relevant code context. **Copy Context (Markdown)** exports the returned GitHub issue information, snapshot file candidates and separately labelled summaries (which may be AI-enhanced). The file candidates are heuristic starting points, not verified fixes.
4. A contributor signs in with GitHub to access personalized issue discovery and profile features.

GitCollab does not grant GitHub repository write access. Contributors still need the repository owner's normal GitHub permissions to push or merge code.

### Project delivery flow

Teams create tasks and group them under outcomes and milestones. Dependencies can be explored in the execution graph; delivery views summarize project state and observed evidence. Simulations are read-only. Recovery actions require a different workspace member's approval and a fresh state check before changes are applied.

Legacy workspace delivery capabilities remain documented separately. The current GitCollab navigation does not expose every workspace or project feature in the repository.

### Repository architecture maps

Open a public repository page to generate a source-grounded architecture map. Static analysis works without an AI provider. When `ARCHITECTURE_AI_API_KEY` is configured on the server, DeepSeek can refine the overview and module descriptions; it cannot add graph nodes, edges, or file paths. Snapshots are pinned to the analyzed Git commit. Generation runs through Redis/BullMQ. See [RepoAtlas architecture and operations](docs/repository-architecture.md).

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

PostgreSQL and Prisma hold durable application state. Socket.IO carries authenticated workspace updates; Redis enables shared delivery and background queues. GitHub webhook deliveries are verified and deduplicated before worker processing. Public architecture generation requires Redis and its worker; realtime behavior can fall back to single-instance delivery when Redis is unavailable.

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

The API listens on port `5000` by default. Check `http://localhost:5000/health/ready` to confirm dependency readiness. PostgreSQL is required. Redis is reported as skipped when REDIS_URL is unset or blank. If configured Redis or PostgreSQL is unavailable, the endpoint returns HTTP 503 without exposing connection details.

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

Architecture generation also needs Redis. Start its worker in a separate server terminal with `npm run worker:repo-atlas`; `npm run start:demo` starts it with the API and the other required workers. Set `REDIS_URL` in the server environment. DeepSeek enhancement is optional: set `ARCHITECTURE_AI_API_KEY` to enhance static module descriptions. `GEMINI_API_KEY` is used by separate analysis features and does not configure RepoAtlas.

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
| [GitHub collaboration](docs/github-platform-and-discovery.md) | GitHub OAuth, issue discovery, repository access, and webhook sync |
| [Product architecture](docs/NEW_PRODUCT_ARCHITECTURE.md) | Current GitCollab routes and service boundaries |
| [Repository architecture](docs/repository-architecture.md) | RepoAtlas behavior, API access, jobs, and limits |
| [Deployment and verification](docs/DEPLOYMENT_AND_VERIFICATION.md) | Current deployment topology and smoke checks |
| [Permissions](docs/permissions.md) | Workspace roles and repository-level isolation |
| [Tenant isolation tests](server/docs/tenant-isolation.md) | Test database safety and authorization coverage |
| [Agent safety](docs/agent-safety-model.md) | Boundaries for deterministic analysis and approved actions |
| [Execution model](docs/execution-model.md) | Outcomes, plan baselines, and dependency rules |
| [Execution intelligence](docs/execution-intelligence.md) | Insights, scenarios, and recovery approvals |
| [Delivery intelligence](docs/delivery-intelligence.md) | Evidence, forecasts, GitHub events, and grounded analysis |
| [Knowledge and integrations](docs/knowledge-and-integrations.md) | Search, OAuth providers, and background sync |
| [Realtime execution](docs/realtime-execution.md) | Workspace rooms, event ordering, and recovery after reconnect |
| [Architecture decisions](docs/architecture-decisions.md) | Design decisions and tradeoffs |
| [Scale and reliability](docs/scale-and-reliability.md) | Failure behavior, operational limits, and release checks |
| [Testing](docs/testing.md) | Unit, API, browser, and manual integration checks |
| [Release operations](docs/release-operations.md) | Docker and production checklist |
| [Render deployment](docs/render-deployment.md) | Demo Blueprint setup and limits |
| [Deprecated features](docs/DEPRECATED_FEATURES.md) | Compatibility notes for removed user journeys |
| [Transformation audit](docs/PRODUCT_TRANSFORMATION_AUDIT.md) | Historical planning snapshot; not current behavior |
| [Project deep analysis](PROJECT_DEEP_ANALYSIS.md) | Source-based architecture and route inventory |

The Prisma schema and migrations in `server/prisma` are the source of truth for database structure. Documentation describes selected product workflows and may not list every API route.

## 🤝 Contributing

Contributions, bug reports, and thoughtful feedback are welcome.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
2. Browse [open tasks and issues](https://github.com/piyusshhjangid/CollabSpace/issues) and check the acceptance criteria before starting larger work.
3. Open a focused pull request with a clear summary and verification notes.

For security reports, follow [SECURITY.md](SECURITY.md). The project is licensed under the [MIT License](LICENSE).

## Join the community 💬

Contributor or just curious? Come share ideas, get help and collaborate on Discord:
**[Join our Discord](https://discord.gg/NRCUFTFT7)**
