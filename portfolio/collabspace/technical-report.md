# CollabSpace Technical Report

## Scope and verification
This report reflects the repository source, Prisma schema/migrations, package manifests, and checked-in tests. Optional integrations require provider credentials. A feature's presence in source does not imply an external account was available for live demonstration.

## Architecture and folders
- `client/`: React + TypeScript SPA, route composition, API clients, feature pages, and Playwright journeys.
- `server/src/routes`, `controllers`, `services`, `repositories`: HTTP routing and layered application logic.
- `server/src/schemas`: Zod request validation.
- `server/src/realtime`: Socket.IO server and workspace presence.
- `server/src/queues`, `workers`: BullMQ jobs for GitHub events, RepoAtlas, notifications, and integrations.
- `server/prisma`: PostgreSQL schema and ordered SQL migrations.
- `docs/`: operations, permissions, feature and architecture guides.

## Responsibilities
The client handles navigation, forms, data views, and real-time UI updates. Express exposes the API, validates requests, enforces authenticated access, and delegates to services/repositories. Prisma maps application models to PostgreSQL.

## Data model
The Prisma schema includes users, workspaces, workspace members, projects, tasks, task dependencies, outcomes/milestones, GitHub accounts/repositories, repository members, issues, pull requests, contributors, activity, notifications, and RepoAtlas jobs/snapshots, among additional execution and integration models. Foreign keys and workspace/repository identifiers establish scope. See `server/prisma/schema.prisma` and migrations for authoritative structure.

## Authentication and authorization
Authentication endpoints support local registration/login and GitHub OAuth. Protected routes use JWT authentication. Workspace context and permission middleware enforce workspace roles. GitHub community membership has repository-level access checks, separate from GitHub's own permissions; joining a CollabSpace repository does not grant GitHub push rights.

## API structure
Express routers are mounted from `server/src/app.ts` under `/api` and auth paths. Feature routers cover workspaces, projects/tasks, GitHub, execution/intelligence, integrations, and RepoAtlas. Request schemas use Zod. Controllers translate HTTP requests to service calls; repositories own persistence operations.

## External integrations
GitHub OAuth and webhook processing are implemented. Webhook event jobs update repository data asynchronously. Optional Gemini enhancement, SMTP, Jira, Linear, GitLab, and Slack require corresponding environment credentials. No credentials are included in this report.

## Background and realtime processing
BullMQ backed by Redis handles GitHub events, RepoAtlas analysis, notifications, and integration sync. Socket.IO provides authenticated workspace updates and presence; a Redis adapter supports multi-instance delivery when Redis is available. Some API realtime delivery can fall back to one process without Redis, while queued workflows require Redis.

## Security measures found in source
- Password hashing and JWT-based authentication.
- Zod request validation and centralized error handling.
- Workspace and repository access checks in protected endpoints.
- Webhook signature verification and event deduplication.
- GitHub credentials are stored through the integration credential handling paths; secrets are configured through environment variables.
- RepoAtlas constrains source file counts/sizes, excludes generated/vendor content, pins snapshots to commit SHAs, and validates graph items against fetched paths.

## Testing strategy
Server has Vitest unit and integration suites. Client uses Vitest and Playwright. GitHub workflows build/lint client and server and build a deployment image. Tests requiring a database need a migrated, disposable local PostgreSQL test database; browser journeys may require credentials or fixture configuration.

## Deployment
Docker Compose and a Render Blueprint are present. Local client startup: `cd client; npm ci; npm run dev`. Server: configure `server/.env`, then `cd server; npm ci; npx prisma generate; npx prisma migrate deploy; npm run dev`. PostgreSQL is required; Redis supports queues and shared realtime. GitHub OAuth/webhooks and optional integrations require their own credentials and public callback/webhook URLs.

## Local demonstration limitations
The repository's checked-in env examples contain placeholders, not credentials. GitHub OAuth, live repository data, webhook delivery, SMTP, and provider integrations cannot be demonstrated without credentials. Use seeded/local demo data only if an existing seed mechanism is present; do not invent real users or business metrics.
