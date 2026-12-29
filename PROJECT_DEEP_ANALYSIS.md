# CollabSpace — Project Deep Analysis

> **Source snapshot:** this report describes repository commit `71a386d` (the `main` tip used for this documentation review). It is a point-in-time inventory, not a release-status claim. Update it when routes, services, or deployment files change; the README and focused guides are the maintained operational references.

## Scope and evidence

This report describes the source in the current workspace. It distinguishes the interface currently reachable through the client router from additional server capabilities. It also distinguishes code presence from successful execution. No application, test suite, build, migration, or external integration was run during this analysis. No packages were installed and no implementation files were changed.

The report covers application architecture, data, features, and operations. A cybersecurity assessment, authentication internals, and security configuration are outside its scope. Related implementation details are omitted from the inventories. The appendices provide a file tree, a data-model inventory, and an inventory of the ordinary application routes. File names in the tree are an index, not a claim that every file was read in full.

## 1. Project overview

CollabSpace is a GitHub-oriented collaboration application for maintainers and contributors. Its current interface brings connected repositories, GitHub issues presented as tasks, pull requests, contributors, activity, and repository architecture into one workspace. It helps maintainers follow contribution activity and helps contributors find work and understand the relevant code.

The repository also contains a broader workspace/project delivery system. Its server implements projects, tasks, dependencies, delivery health, scenarios, recovery plans, knowledge, and integrations. The current client router redirects several former delivery pages to repository-focused screens. Those server capabilities should not be described as fully exposed in the current navigation.

Primary evidence is §5 for the live route definitions, §10 for feature status, and the route and model appendices for the backend surface. The code suggests an actively developed application with migrations, automated checks, and a deployment blueprint. A working deployment or production adoption cannot be established from source alone.

## 2. Technology stack

| Technology | Where and why |
| --- | --- |
| TypeScript and JavaScript | Most application code is TypeScript. Node scripts and configuration also use JavaScript modules. |
| React 19 and React DOM | The client renders pages and reusable components. §5 explains the provider hierarchy. |
| React Router 7 | §5 lists the paths in `client/src/App.tsx` and the redirects. |
| TanStack Query 5 | Queries and mutations manage remote data, loading, and refresh behavior. The default query stale time is 30 seconds in `client/src/main.tsx`. |
| Redux Toolkit 2 and React Redux | The store holds shared UI and session-related state. Workspace context exposes the selected workspace to descendants. |
| Tailwind CSS 4, Lucide React, custom CSS | Tailwind utility classes and component styles supply the interface. RepoAtlas has dedicated styles under `client/src/components/repo-atlas/`. |
| Vite 8 | Client development server and production bundler. `client/vite.config.ts` registers React and Tailwind and proxies local API requests. |
| Node.js and Express 5 | HTTP application, route composition, controllers, and JSON responses in `server/src/app.ts`. The deployment image uses Node 22. |
| PostgreSQL and Prisma 7 | The relational schema and migrations live in `server/prisma/`. The application uses the PostgreSQL adapter in `server/src/db/prisma.ts`. |
| Redis, BullMQ, and ioredis | Queues and background jobs use Redis. The Socket.IO adapter can use Redis for cross-instance delivery. |
| Socket.IO | The server emits workspace events and presence updates. The client has the corresponding library and realtime integration code. |
| Zod | Server request schemas and typed validation, including task and project inputs. |
| RepoAtlas parsing tools | `server/src/lib/repo-atlas/` uses source analysis, including es-module-lexer and esbuild. The server manifest also includes Babel parser. A dependency declaration alone does not establish how every package is used. |
| GitHub REST API | Repository metadata, issues, pull requests, activity, and source retrieval are integrated through server services and workers. |
| Gemini | Optional description enhancement in RepoAtlas and optional knowledge embeddings. Static analysis remains available when enhancement is absent or fails. |
| Vitest, Supertest, Playwright, ESLint | Unit/API tests, browser smoke tests, and client linting. Test results were not measured in this review. |
| Docker, Render, GitHub Actions | Local service composition, the Render image and blueprint, and CI jobs. See §14. |

Exact declared package versions are in `client/package.json` and `server/package.json`. The lockfiles record resolved dependencies. Version ranges describe the manifests, not the installed runtime.

## 3. Directory structure

The full tracked and unignored file tree is in Appendix A. Important boundaries are listed here.

| Path | Responsibility |
| --- | --- |
| `client/src/` | Browser application, pages, components, data access, hooks, context, store, and types. |
| `client/src/pages/` | Route-level screens, including some older project and task pages that the current router does not mount. |
| `client/src/api/` | Typed functions for HTTP calls. `repoAtlas.ts` provides the architecture and context-export requests. |
| `client/src/components/layout/` | Application shell, navigation, top bar, and workspace selection. |
| `client/src/components/github/` | Reusable issue cards, filters, detail views, and related presentation. |
| `client/src/components/repo-atlas/` | Diagram layout, connection priority, file pagination, context export, and diagram styling. |
| `client/src/hooks/` and `client/src/context/` | Data hooks and shared context. |
| `client/src/store/` | Redux store and slices. |
| `client/e2e/` | Browser journey tests. |
| `server/src/routes/` | Express endpoint definitions. The mount prefixes are in `server/src/app.ts`. |
| `server/src/controllers/` | Translate HTTP parameters and bodies into service calls and responses. |
| `server/src/services/` | Application operations and orchestration across data stores and integrations. |
| `server/src/repositories/` | Prisma-backed persistence and query helpers. Some services also call Prisma directly. |
| `server/src/schemas/` | Zod input schemas. |
| `server/src/middleware/` | Request processing, validation, logging, error handling, and session-related components. |
| `server/src/lib/` | Shared algorithms and helpers, including graph calculations and RepoAtlas analysis. |
| `server/src/queues/` and `server/src/workers/` | Background queue definitions and worker entry points. |
| `server/src/realtime/` | Socket.IO events, workspace rooms, and presence. |
| `server/prisma/` | Prisma schema and SQL migration history. |
| `server/src/generated/` | Generated Prisma client output. Treat it as generated code when reviewing changes. |
| `docs/`, `portfolio/`, `output/` | Documentation and presentation artifacts. Files in these folders are not evidence that a feature is reachable. |
| `.github/workflows/` | CI workflow configuration. |

The primary entry points are `client/src/main.tsx` and `server/src/index.ts`. Important configuration includes `client/vite.config.ts`, the TypeScript configurations, `server/prisma.config.ts`, `docker-compose.yml`, `Dockerfile.render`, and `render.yaml`. Ignored local dependencies and build output are outside the tree inventory.

## 4. Application architecture

The main application is a modular monolith with a separate browser client and background worker processes. The server divides HTTP routing, request handling, business operations, and data access into folders. This separation is conventional rather than absolute because several services access Prisma directly.

```mermaid
flowchart TD
  Browser[React client] -->|HTTP| API[Express application]
  API --> Routes[Route modules]
  Routes --> Controllers[Controllers]
  Controllers --> Services[Services]
  Services --> Repos[Repositories]
  Repos --> Prisma[Prisma client]
  Services --> Prisma
  Prisma --> DB[(PostgreSQL)]
  Services --> Queue[Redis / BullMQ]
  Queue --> Workers[Background workers]
  Workers --> DB
  Workers --> GitHub[GitHub API]
  Services --> GitHub
  API --> Socket[Socket.IO]
  Socket -->|workspace events| Browser
```

The worker-to-database arrow represents access through the server’s Prisma client. The diagram simplifies intermediate modules. The HTTP client is organized under `client/src/api/` and `client/src/lib/api.ts`. Vite proxies local requests to port 5000. In the Render image the server can also serve the built client from `public/`.

A typical request reaches an Express route, passes through applicable middleware, enters a controller, and calls a service. The service invokes repository functions or Prisma directly. The controller returns JSON or forwards an error to the common handler. Some mutations invalidate cached summaries and publish a realtime event. The task flow in §11 shows concrete examples.

## 5. Frontend analysis

`client/src/main.tsx` mounts React with Redux, TanStack Query, the application’s user-session context, and BrowserRouter. It applies the saved theme or the browser preference before rendering. `client/src/components/layout/Shell.tsx` loads workspaces, selects an available workspace, provides workspace context, and coordinates the sidebar and top bar. The theme preference is saved in browser storage.

| Route | Screen and behavior |
| --- | --- |
| `/` | `HomePage.tsx` shows repository metrics, connected repositories, and recent activity from the GitHub overview query. It handles loading, errors, and an empty repository list. |
| `/repositories` | `GithubRepositoriesPage.tsx` lists connected and available repositories, supports connection and synchronization, and provides repository membership workflows. |
| `/codebase` | `CodebaseGuidePage.tsx` links repository context, architecture, tasks, and other repository views. |
| `/repositories/:repositoryId/architecture` | `RepoAtlasPage.tsx` loads a snapshot, requests generation, polls active jobs, and offers exports. |
| `/repositories/public/:owner/:name/architecture` | The same page handles public repository analysis through a separate API path. |
| `/tasks` and `/tasks/:taskId` | `GithubTasksPage.tsx` and `GithubTaskDetailPage.tsx` present GitHub issues as tasks, with discovery, details, comments, and contribution actions. |
| `/pull-requests` | `GithubPullRequestsPage.tsx` lists repository pull requests and supports a merge action where available. |
| `/contributors` and `/contributors/:contributorId` | Contributor lists and profiles are rendered by the corresponding GitHub pages. |
| `/activity` | `GithubActivityPage.tsx` displays repository activity. |
| `/login`, `/signup`, `/onboarding` | Entry and onboarding screens. Session internals are outside this report. |
| `/workspaces`, `/projects`, `/execution`, `/delivery-health`, `/insights` | Redirects in the current router. The older project and task components remain in the source tree. |

`/repositories/:repositoryId` redirects to the architecture view. The catch-all route redirects to `/`. Navigation items are defined in `client/src/components/layout/SideBar.tsx`. The layout uses responsive utility classes and dedicated styles. Shared controls include `Button.tsx`, `Badge.tsx`, and the GitHub presentation components.

Forms use React component state and mutations. Server schemas provide authoritative validation. Examples include repository selection and issue filters in the GitHub pages and file selection in `ContextExportPanel.tsx`. Query state supplies loading and error views. The exact visual appearance and accessibility were not verified in a browser.

## 6. Backend analysis

`server/src/index.ts` loads environment configuration, creates an HTTP server, attaches Socket.IO, connects to PostgreSQL, and starts listening on the configured port or 5000. The Redis adapter is optional for realtime delivery. The code logs a fallback to single-instance delivery if the adapter cannot connect. PostgreSQL connection failure prevents the listener from starting.

`server/src/app.ts` composes the route modules and provides health endpoints. `/health/live` returns process liveness. `/health/ready` checks PostgreSQL. The API also exposes `/api/ping`. If `public/index.html` exists, the server can serve the built client and return its entry page for browser navigation.

The route files define HTTP methods and URL patterns. Controllers such as `task.controller.ts` convert request data to service inputs. Services such as `task.service.ts` coordinate operations, and repositories such as `task.repository.ts` implement persistence. Zod schemas live in `server/src/schemas/`. The common error handler is `server/src/middleware/errorHandler.ts`. Request identifiers and logging are configured in the app composition.

Worker entry points live in `server/src/workers/`. The RepoAtlas worker downloads a repository archive, analyzes it, saves a snapshot, and updates job state. Other workers process GitHub events, recovery, provider synchronization, and notifications. They are separate processes in local development. The demo launcher supervises a subset together.

The server handles source archives in memory through `server/src/lib/repo-atlas/archive.ts` and related analysis code. The source-context feature reads selected files from GitHub. No general user-facing file-upload screen was identified in the active route tree.

## 7. Database analysis

The database is PostgreSQL. `server/prisma/schema.prisma` defines models, field types, relations, and indexes. `server/prisma/migrations/` contains SQL migrations. `server/prisma.config.ts` points Prisma to the schema and migrations. The runtime connection uses `DATABASE_URL` in `server/src/db/prisma.ts`. The complete domain-field inventory is in Appendix B.

Workspace records connect to projects, members, and task records. GitHub repositories have their own membership and imported issue, pull-request, contributor, and activity records. RepoAtlas stores jobs and commit-specific snapshots, plus task-to-code links. The delivery system adds outcomes, goals, milestones, dependencies, plans, evidence, scenarios, and recovery records.

```mermaid
erDiagram
  workspaces ||--o{ workspace_members : includes
  workspaces ||--o{ projects : contains
  workspaces ||--o{ tasks : scopes
  projects ||--o{ tasks : contains
  tasks ||--o{ task_status_history : records
  github_repositories ||--o{ github_issues : contains
  github_repositories ||--o{ github_pull_requests : contains
  github_repositories ||--o{ github_repository_members : includes
  github_issues ||--o{ repo_atlas_task_links : links
```

This is a selected relationship view, not the full schema. Consult Appendix B and the Prisma schema for nullability, field types, relation definitions, and database indexes. Most entity identifiers in the core project/task models are UUIDs. A task also has a unique optional display key and a status. The task repository uses cursor pagination ordered by creation time and ID. Its status-count function currently retrieves status values and counts them in application memory.

The migration history includes the initial schema and later additions for delivery, GitHub repositories, discovery, RepoAtlas, and task code links. The schema and migrations are source evidence. Whether a specific database has applied them was not checked. No seed command is defined in the server package scripts.

## 8. API documentation

Appendix C lists the application route declarations, their mounted URLs, handlers, and named body schemas where present. Paths are relative to the server origin. Path placeholders are required route parameters. The inventory excludes authentication and other security-specific routes. It is a source inventory and has not been exercised against a running server.

For many ordinary endpoints the response is a JSON object with `success`, `message`, and `data`. Individual handlers may return another shape. Health endpoints and RepoAtlas responses are examples. Read the controller named in Appendix C for the precise contract. The project and task contracts below were checked directly.

| Endpoint | Inputs | Result |
| --- | --- | --- |
| `POST /api/workspaces` | JSON `name`, trimmed, 1–100 characters | Created workspace in the response envelope, HTTP 201 on success. |
| `PATCH /api/workspaces/:workspaceId` | JSON `name` with the same length constraint | Updated workspace response. |
| `GET /api/workspaces/:workspaceId/projects` | Workspace ID in the path | Project list in `data`. |
| `POST /api/workspaces/:workspaceId/projects` | `name`, optional `description` and `outcomeId` | Created project, HTTP 201. |
| `GET /api/projects/:projectId/summary` | Required `workspaceId` query parameter | `data.projectId` and `data.taskCounts`. The response includes summary-cache headers. |
| `GET /api/projects/:projectId/tasks` | Required `workspaceId` query parameter, optional `limit` and `cursor` | `data` is the task list. `meta` has `limit`, `nextCursor`, and `hasMore`. Limit defaults to 20 and accepts 1–100. |
| `POST /api/projects/:projectId/tasks` | Required `workspaceId` query parameter. JSON `title`, optional `completed` and `status` | Created task, HTTP 201. Status values are `TODO`, `IN_PROGRESS`, and `DONE`. |
| `PATCH /api/projects/:projectId/tasks/:taskId` | Workspace context and at least one of `title`, `completed`, or `status` | Updated task in `data`. |
| `GET /api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture` | Workspace and repository IDs | Repository summary, latest snapshot if present, and latest job if present. |
| `POST .../architecture/generate` | Same path IDs | Job view and `reused` flag. Generation continues in a worker. |
| `POST .../architecture/export` | JSON `paths` array of selected source paths | Repository, commit, files with path and content, total bytes, and limits. |
| `PUT .../issues/:issueNumber/code-links` | JSON `links` with `moduleId` and `filePath` | Saved code links. |

The task create and update controllers use HTTP errors for invalid inputs and failed operations. Exact messages and status mappings are defined in the error helper and handler. GitHub discovery, repository, and delivery endpoints have their own controller contracts. External calls can fail or be rate limited. A full response schema for every endpoint is not defined in one generated API specification in the files reviewed.

## 9. User access and sessions

The application presents sign-in, registration, onboarding, and workspace membership experiences. The active router distinguishes guest and signed-in screens. Workspace and repository membership affect which actions appear in the interface. Authentication internals, security configuration, and vulnerability analysis are outside the scope of this report.

## 10. Feature breakdown

| Feature | Implementation and current exposure |
| --- | --- |
| Repository dashboard | Reachable. `HomePage.tsx` consumes the overview API in `githubPlatform.ts`. `github-platform.service.ts` coordinates repository data. Metrics depend on imported records. |
| Repository connection and membership | Reachable through `GithubRepositoriesPage.tsx`. The platform routes, controller, and service manage connected repositories, members, and invitations. External GitHub access and a configured service are needed for live operations. |
| Issue discovery | Reachable through `GithubTasksPage.tsx` and `githubDiscovery.ts`. `github-issue-discovery.service.ts` searches or reads saved issues. `github-issue-matcher.service.ts` ranks candidates using profile and issue information. Matching is heuristic. |
| Contribution workflow | Reachable through task details, comments, claims, and maintainer decisions in `github-platform.routes.ts`. The platform service links the CollabSpace workflow with GitHub data. Actual synchronization depends on the integration and workers. |
| Pull requests | Reachable through `GithubPullRequestsPage.tsx` and platform endpoints. A merge operation is exposed. This review did not execute a merge. |
| Contributors and activity | Reachable through the contributor, profile, and activity pages. The backend stores GitHub contributor and event records. The UI can display contributors without a CollabSpace account. |
| RepoAtlas | Reachable through repository architecture routes. `RepoAtlasPage.tsx` and `RepoAtlasDiagram.tsx` display a commit-specific map, connection details, zoom, search, and pinned highlighting. Generation requires Redis and the RepoAtlas worker. |
| Code context export | Reachable from RepoAtlas. `ContextExportPanel.tsx` supports selection and include/exclude filtering. The connected-repository endpoint accepts up to 30 files, 32 KB each and 512 KB total. The interface supports copy and download. |
| Task-to-code links | Server endpoints and client API functions exist in `repo-atlas.routes.ts` and `repoAtlas.ts`. Link persistence is implemented in `repo-atlas.service.ts`. The current availability of the editing control from each task screen was not established in this review. |
| Architecture descriptions | Static analysis is always the baseline. `enhance.ts` optionally asks Gemini for descriptions using the computed graph and documentation excerpts. The code falls back to static output if enhancement fails. |
| Workspace project/task management | Server CRUD and older client pages exist. The current router redirects `/projects` and `/workspaces`, so those pages are not available through their former routes. |
| Delivery intelligence | Server routes and services implement dependency graphs, analytics, delivery health, scenarios, recovery, and agent runs. Current client routes redirect away from the former delivery screens. Treat these as backend capabilities rather than a current end-to-end UI. |
| Knowledge and external integrations | Server endpoints and services support knowledge documents and search plus provider integration workflows. No dedicated active navigation entries were identified in `App.tsx`. Runtime availability depends on external configuration. |

RepoAtlas uses a bounded analysis of source files. `analyzer.ts` declares 20,000 tree entries, 1,200 analyzed files, and an 80,000-byte source limit. It resolves supported JavaScript/TypeScript imports and derives labels and some HTTP relationships. Other language extensions can be classified, which does not imply equivalent import analysis for those languages. `diagram.ts` filters test paths, deduplicates links, and caps diagram edges at 12,000. The client’s `connection-priority.ts` selects a smaller set of useful links for display. The source graph and visible diagram therefore have different counts.

## 11. Application workflows

### Repository architecture generation

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client
  participant A as API
  participant Q as Redis queue
  participant W as RepoAtlas worker
  participant G as GitHub
  participant D as PostgreSQL
  U->>C: Generate map
  C->>A: POST generation request
  A->>D: Create or reuse job
  A->>Q: Enqueue analysis
  A-->>C: Job status
  Q->>W: Process job
  W->>G: Retrieve branch and archive
  W->>W: Analyze files and relationships
  W->>D: Save snapshot and job result
  C->>A: Poll while job is active
  A-->>C: Snapshot and job state
```

The worker can reuse a snapshot for the same commit and supported schema version. A push can schedule another analysis. The page handles queued, running, failed, and older-snapshot states. Rate-limited responses pause automatic retries. The diagram links to commit-specific source paths.

### Repository contribution work

1. A user selects a repository or joins its CollabSpace community through the repository interface.
2. The task page loads repository issues or discovery results. Filters and saved items affect the view.
3. The task detail page displays the issue and available contribution actions. The platform API handles comments, claims, and decisions.
4. GitHub events and synchronization update stored repository activity. The activity and pull-request views read the resulting records.
5. A maintainer can request a pull-request merge through the platform endpoint. Success depends on GitHub accepting the operation.

### Creating a workspace project task through the API

1. The client sends a task body to `POST /api/projects/:projectId/tasks` with workspace context.
2. The route validates the body and the controller calls `createTaskService`.
3. The service checks the workspace and project relationship, resolves status, and calls `createTask`.
4. The repository writes the task with a UUID and a display key. The service records an audit entry.
5. The controller invalidates summary caches, attempts a realtime event, and returns HTTP 201.

The older task page is present in source, but the current `/tasks` route uses GitHub tasks. Updating a project task follows `updateTaskService` and the repository update path. Deleting a project is exposed by the project API. A general payment workflow was not found in the reviewed application routes.

## 12. Dependencies and configuration

The two package manifests have separate production and development dependencies and separate lockfiles. Client dependencies are described in §2. The server uses Express, Prisma’s PostgreSQL adapter, pg, Redis clients, BullMQ, Socket.IO, Zod, archive and parsing libraries, and optional service clients. Development dependencies include TypeScript, tsx, Vitest, Supertest, Prisma CLI, and type declarations.

The following non-credential settings are relevant to operation.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection location used by Prisma. |
| `REDIS_URL` | Redis connection location for queues and optional cross-instance realtime delivery. |
| `PORT` | HTTP listener port, default 5000. |
| `CLIENT_ORIGIN` / `CORS_ORIGINS` | Browser origins used by the server’s HTTP and realtime configuration. |
| `APP_BASE_URL` / `PUBLIC_SERVER_URL` | Public application and server locations used by external workflows. |
| `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` | Optional model selection for descriptions and embeddings. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `EMAIL_FROM` | Optional email transport and sender configuration. |
| Provider-specific redirect URI settings | Location used by configured external integrations. |

Example environment files are in the root and server directories. Optional integrations require their own external configuration. No actual values or credentials are included here. The development and production scripts appear in §19. Dependency age or unused-package status was not independently checked against registries or a full bundler analysis.

## 13. Testing and code quality

The server has Vitest unit and integration configurations, Supertest, and tests under `server/src/__tests__/`. The client has Vitest tests under `client/src/__tests__/` and a Playwright journey in `client/e2e/contributor-journey.spec.ts`. `docs/testing.md` describes local test prerequisites and an isolated test database.

The CI workflow runs server unit and integration tests plus a build, client tests plus lint and build, and a production Docker image build. The browser journey is documented separately and is not a step in the inspected CI workflow. Test files exist, but no tests were run for this report. Coverage percentages, current pass rates, and runtime performance are unknown.

Naming follows route/controller/service/repository suffixes on the server. Client pages and components use PascalCase, hooks use `use…` names, and API modules group request functions by feature. Some older screens and newer repository-first screens coexist. The persistence boundary is useful but not universal because some services use Prisma directly.

## 14. Deployment and DevOps

`Dockerfile.render` builds the client and server in separate Node 22 stages, generates the Prisma client, and copies the built application into a runtime image. The container runs database migrations before `npm run start:demo`. The demo supervisor starts the API and GitHub, recovery, integration-sync, and RepoAtlas workers. It stops the group if a child exits unexpectedly. The email worker is not included in that supervisor.

`render.yaml` defines a free-plan web service, PostgreSQL, and Redis-compatible Key Value service. The readiness path is `/health/ready`. `docs/render-deployment.md` describes the limited demo setup and notes free-service sleep and resource limits. The document’s worker list is less complete than the current supervisor script. Actual Render service availability and billing were not verified.

`docker-compose.yml` defines PostgreSQL, Redis, application services, and workers. The `app` profile enables the application stack and the `email` profile includes the notification worker. The local images and versions differ from the CI PostgreSQL service. `.github/workflows/ci.yml` builds and tests on pull requests and pushes to main.

## 15. Current project status

The strongest evidence of current UI scope is `client/src/App.tsx`. Repository-first navigation is implemented there. The backend contains a much wider delivery and workspace API. Older client pages and hooks exist, but their existence does not establish a reachable screen. No live service was checked.

RepoAtlas has a complete source path from the page through the queue, worker, analysis, snapshot persistence, and display. It still depends on external services and an applied database schema. The code supports older snapshot versions and prompts regeneration. Exact behavior on a real repository remains unverified in this review.

The repository contains migration history through RepoAtlas task links. A targeted review of TODO comments was not sufficient to establish that all planned features are complete. No claim is made about the state of a deployed database, connected GitHub account, or running workers.

## 16. Bugs and potential problems

These are source-based observations. None was reproduced at runtime.

| Severity | Observation | Impact and evidence |
| --- | --- | --- |
| High, confirmed behavior | Several legacy routes redirect. | Users cannot open the former project and delivery screens via those paths even though server operations remain. `client/src/App.tsx` defines the redirects. Whether this is a bug depends on product intent. |
| Medium, potential | Project deletion catches all errors in `deleteProjectService`. | A persistence or audit failure can be reported as “Project not found,” making diagnosis harder. A runtime failure was not reproduced. |
| Medium, potential | Task creation and audit writing are separate operations. | If audit writing fails after task creation, the request may fail although the task already exists. `task.service.ts` shows the order. Transaction behavior across the full call was not tested. |
| Medium, potential | Status counts are computed after fetching status rows. | Memory and query work grow with project task count. `getTaskCountsByStatus` in `task.repository.ts` provides the evidence. |
| Medium, confirmed dependency | Map generation needs Redis and a running worker. | A queue failure marks the job failed and returns an unavailable response. `repo-atlas.service.ts` contains the behavior. |
| Medium, potential | Static analysis is bounded. | Large repositories may be truncated and some imports may remain unresolved. `analyzer.ts` and the graph statistics expose limits and warnings. |
| Low, confirmed drift | Deployment documentation omits RepoAtlas in its worker list. | The supervisor includes it in `server/scripts/run-web-and-workers.mjs`. Operators reading only `docs/render-deployment.md` may miss that dependency. |

No security weaknesses were assessed. No memory leak, database corruption, or production incident was demonstrated by this source review.

## 17. Improvement recommendations

1. Decide which delivery and workspace APIs should remain product-facing and document the intended route map.
2. Make task creation and audit outcomes consistent when a later operation fails.
3. Replace application-side status counting with a database aggregation if measurements justify it.
4. Preserve distinct failure causes in project deletion so operators can diagnose errors.
5. Add end-to-end coverage for repository connection, map generation, and task-to-code editing using isolated fixtures.
6. Verify worker startup and queue availability in deployment smoke checks.
7. Keep deployment documentation aligned with the actual supervisor process list.
8. Measure diagram layout and analysis time on representative repository sizes before changing limits.
9. Publish endpoint contracts alongside controllers to reduce client/server drift.
10. Review whether older pages and hooks should be restored, retained as internal tools, or removed after product decisions.

These are recommendations only. No implementation changes were made.

## 18. Dependency and integration map

| Caller | Dependency | Data or effect |
| --- | --- | --- |
| `HomePage.tsx` | `githubPlatform.ts` → platform routes | Overview metrics, repositories, and activity. |
| `GithubTasksPage.tsx` | `githubDiscovery.ts` and `githubPlatform.ts` | Discovery results, saved issues, and repository tasks. |
| `GithubTaskDetailPage.tsx` | Platform API | Issue detail, comments, and contribution actions. |
| `RepoAtlasPage.tsx` | `repoAtlas.ts` → RepoAtlas controller/service | Snapshot, job state, code context, and code links. |
| `repo-atlas.worker.ts` | Archive reader, analyzer, optional enhancer, repository helpers | GitHub archive becomes a stored commit-specific snapshot. |
| `task.controller.ts` | `task.service.ts` → `task.repository.ts` | Project task operations and history. |
| `project.controller.ts` | `project.service.ts` → project repository | Project records and outcome links. |
| `analytics.service.ts` and delivery services | Graph utilities and analytics repository | Calculated delivery metrics, dependencies, and history. |
| `knowledge.service.ts` | Knowledge repository and optional embedding provider | Document chunks and search results. |
| `integrations.service.ts` | Provider-specific external systems | Jira, Linear, GitLab, and Slack integration operations. Live connections were not checked. |
| `realtime/server.ts` | Prisma counters, presence helpers, Socket.IO | Workspace event sequence and presence updates. |

The client is coupled to API response shapes in `client/src/api/`. Route handlers are coupled to service interfaces, and services are coupled to Prisma models and external API behavior. Queue-backed features are more operationally dependent because they need both Redis and a worker. Static RepoAtlas output does not require Gemini.

## 19. Developer guide

These commands are supported by the package scripts or documented setup. They are reference commands and were not executed during this review. Use a local PostgreSQL database and Redis instance for the full workflow. Configure the existing example environment files for the intended local services. Optional external integrations require their own setup.

```powershell
Set-Location C:\CollabSpace\server
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run dev
```

In another terminal

```powershell
Set-Location C:\CollabSpace\client
npm ci
npm run dev
```

For background processing, use separate terminals in `server` for the needed workers

```powershell
npm run worker:github
npm run worker:repo-atlas
npm run worker:recovery
npm run worker:integrations
npm run worker
```

The last command starts the email notification worker and requires its optional email setup. Each worker command is a separate long-running process.

```powershell
# In server
npm run test:unit
npm run test:integration
npm run build
npm start

# In client
npm test
npm run lint
npm run build
npm run preview
npm run test:e2e
```

Integration tests need the isolated test database described in `docs/testing.md`. The browser journey needs a running application and a prepared test account. The server script `start:demo` runs the compiled API and supervised workers. The Compose file provides local services, and `Dockerfile.render` builds the combined image. No package script for database seeding was found.

## 20. Executive summary

CollabSpace combines a repository-first React interface with an Express and PostgreSQL backend. GitHub data flows through platform services and background workers. RepoAtlas adds a commit-specific architecture view and bounded source-context export. Socket.IO supports workspace events and presence.

The main strengths are the clear route and service organization, the repository-focused UI, migration history, and the separation of background analysis from HTTP requests. The main limitations are the gap between older delivery APIs and current navigation, dependence on external services for live workflows, and the absence of runtime verification in this review.

The ten recommended next steps are listed in §17. Prioritize the product-scope decision, reliable task mutation outcomes, and end-to-end verification of repository and map workflows. The appendices provide the source inventory for follow-up work.

## Appendix A — Repository file tree

This inventory uses Git-tracked and unignored files at the time of review, plus this report. It excludes Git internals and ignored local files such as installed packages, local environment files, and build output. Generated files that are tracked appear in the tree.

```text
CollabSpace/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   ├── contribution_help.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── ci.yml
│   └── PULL_REQUEST_TEMPLATE.md
├── client/
│   ├── e2e/
│   │   └── contributor-journey.spec.ts
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── __tests__/
│   │   │   ├── api.test.ts
│   │   │   ├── authApi.test.ts
│   │   │   ├── authSession.test.ts
│   │   │   ├── authSlice.test.ts
│   │   │   ├── onboarding.test.ts
│   │   │   ├── queryCacheSecurity.test.ts
│   │   │   ├── repoAtlasLayout.test.ts
│   │   │   ├── routesAndValidation.test.ts
│   │   │   └── setup.ts
│   │   ├── api/
│   │   │   ├── auth.ts
│   │   │   ├── githubDiscovery.ts
│   │   │   ├── githubPlatform.ts
│   │   │   ├── projects.ts
│   │   │   ├── repoAtlas.ts
│   │   │   ├── tasks.ts
│   │   │   └── workspaces.ts
│   │   ├── assets/
│   │   │   ├── hero.png
│   │   │   ├── react.svg
│   │   │   └── vite.svg
│   │   ├── components/
│   │   │   ├── auth/
│   │   │   │   ├── GuestRoute.tsx
│   │   │   │   ├── OnboardingRoute.tsx
│   │   │   │   └── ProtectedRoute.tsx
│   │   │   ├── board/
│   │   │   │   ├── BoardToolbar.tsx
│   │   │   │   ├── KanbanColumn.tsx
│   │   │   │   ├── ProjectBoard.tsx
│   │   │   │   └── TaskModal.tsx
│   │   │   ├── github/
│   │   │   │   ├── ContributorProfileModal.tsx
│   │   │   │   ├── GithubPageParts.tsx
│   │   │   │   ├── githubPageStyles.ts
│   │   │   │   ├── IssueCard.tsx
│   │   │   │   ├── IssueDetailDrawer.tsx
│   │   │   │   └── IssueFiltersBar.tsx
│   │   │   ├── home/
│   │   │   │   ├── QuickActions.tsx
│   │   │   │   ├── RecentProjects.tsx
│   │   │   │   └── StatCard.tsx
│   │   │   ├── layout/
│   │   │   │   ├── Shell.tsx
│   │   │   │   ├── SideBar.tsx
│   │   │   │   ├── TopBar.tsx
│   │   │   │   └── WorkspaceSwitcher.tsx
│   │   │   ├── repo-atlas/
│   │   │   │   ├── connection-priority.ts
│   │   │   │   ├── ContextExportPanel.tsx
│   │   │   │   ├── diagram-layout.ts
│   │   │   │   ├── flow-layout.ts
│   │   │   │   ├── mapped-file-layout.ts
│   │   │   │   ├── mapped-file-pages.ts
│   │   │   │   ├── repo-atlas-diagram.css
│   │   │   │   └── RepoAtlasDiagram.tsx
│   │   │   ├── Badge.tsx
│   │   │   ├── Button.tsx
│   │   │   ├── Logo.tsx
│   │   │   ├── PermissionNotice.tsx
│   │   │   ├── ProjectCard.tsx
│   │   │   └── TaskCard.tsx
│   │   ├── context/
│   │   │   ├── AuthContext.tsx
│   │   │   ├── authContextDef.ts
│   │   │   └── WorkspaceContext.tsx
│   │   ├── hooks/
│   │   │   ├── useAuth.ts
│   │   │   ├── usePermissions.ts
│   │   │   ├── useProjects.ts
│   │   │   ├── useTaskMutations.ts
│   │   │   ├── useTasks.ts
│   │   │   ├── useWorkspaceOverview.ts
│   │   │   ├── useWorkspaceRole.ts
│   │   │   └── useWorkspaces.ts
│   │   ├── lib/
│   │   │   ├── api.ts
│   │   │   ├── authSession.ts
│   │   │   └── githubOAuth.ts
│   │   ├── pages/
│   │   │   ├── CodebaseGuidePage.tsx
│   │   │   ├── GithubActivityPage.tsx
│   │   │   ├── GithubContributorProfilePage.tsx
│   │   │   ├── GithubContributorsPage.tsx
│   │   │   ├── GithubPullRequestsPage.tsx
│   │   │   ├── GithubRepositoriesPage.tsx
│   │   │   ├── GithubTaskDetailPage.tsx
│   │   │   ├── GithubTasksPage.tsx
│   │   │   ├── HomePage.tsx
│   │   │   ├── LoginPage.tsx
│   │   │   ├── OnboardingPage.tsx
│   │   │   ├── ProjectPage.tsx
│   │   │   ├── RepoAtlasPage.tsx
│   │   │   ├── SignUpPage.tsx
│   │   │   ├── TasksPage.tsx
│   │   │   └── WorkspaceManagementPage.tsx
│   │   ├── store/
│   │   │   ├── slices/
│   │   │   │   ├── authSlice.ts
│   │   │   │   └── uiSlice.ts
│   │   │   ├── hooks.ts
│   │   │   └── store.ts
│   │   ├── types/
│   │   │   ├── api.ts
│   │   │   ├── auth.ts
│   │   │   ├── filters.ts
│   │   │   ├── navigation.ts
│   │   │   ├── project.ts
│   │   │   ├── task.ts
│   │   │   └── workspace.ts
│   │   ├── App.css
│   │   ├── App.tsx
│   │   ├── index.css
│   │   └── main.tsx
│   ├── .dockerignore
│   ├── .gitignore
│   ├── Dockerfile
│   ├── eslint.config.js
│   ├── index.html
│   ├── nginx.conf
│   ├── package-lock.json
│   ├── package.json
│   ├── playwright.config.ts
│   ├── tsconfig.app.json
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   ├── vite.config.ts
│   └── vitest.config.ts
├── docs/
│   ├── agent-safety-model.md
│   ├── architecture-decisions.md
│   ├── delivery-intelligence.md
│   ├── execution-intelligence.md
│   ├── execution-model.md
│   ├── github-platform-and-discovery.md
│   ├── knowledge-and-integrations.md
│   ├── permissions.md
│   ├── realtime-execution.md
│   ├── release-operations.md
│   ├── render-deployment.md
│   ├── repository-architecture.md
│   ├── scale-and-reliability.md
│   └── testing.md
├── portfolio/
│   └── collabspace/
│       ├── portfolio-details.md
│       ├── README.md
│       └── technical-report.md
├── server/
│   ├── docs/
│   │   ├── gap-audit.md
│   │   └── tenant-isolation.md
│   ├── prisma/
│   │   ├── migrations/
│   │   │   ├── 0_init/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261003_day46_execution_readiness/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261007_day48_audit_log/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261021_day60_execution_graph/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261026_day70_performance_jobs/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261102_day100_delivery_truth/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261122_day160_control_plane/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261127_github_native_domain/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261127_repository_contributor_access/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261128_github_issue_discovery/
│   │   │   │   └── migration.sql
│   │   │   ├── 20261209_repo_atlas/
│   │   │   │   └── migration.sql
│   │   │   └── 20261209_repo_atlas_task_links/
│   │   │       └── migration.sql
│   │   └── schema.prisma
│   ├── scripts/
│   │   ├── benchmark-project-summary.mjs
│   │   ├── list-dead-letters.mjs
│   │   ├── recreate-test-db.mjs
│   │   └── run-web-and-workers.mjs
│   ├── src/
│   │   ├── cache/
│   │   │   └── projectSummary.ts
│   │   ├── controllers/
│   │   │   ├── agent.controller.ts
│   │   │   ├── ai.controller.ts
│   │   │   ├── analytics.controller.ts
│   │   │   ├── auth.controller.ts
│   │   │   ├── delivery-health.controller.ts
│   │   │   ├── execution.controller.ts
│   │   │   ├── github-discovery.controller.ts
│   │   │   ├── github-platform.controller.ts
│   │   │   ├── github.controller.ts
│   │   │   ├── integration.controller.ts
│   │   │   ├── invitation.controller.ts
│   │   │   ├── knowledge.controller.ts
│   │   │   ├── project.controller.ts
│   │   │   ├── recovery.controller.ts
│   │   │   ├── repo-atlas.controller.ts
│   │   │   ├── scenario.controller.ts
│   │   │   ├── task.controller.ts
│   │   │   └── workspace.controller.ts
│   │   ├── db/
│   │   │   ├── migrations/
│   │   │   │   ├── 001_create_users.sql
│   │   │   │   ├── 002_create_workspaces.sql
│   │   │   │   ├── 003_create_projects.sql
│   │   │   │   ├── 004_add_indexes.sql
│   │   │   │   ├── 004_create_tasks.sql
│   │   │   │   ├── 005_add_refresh_tokens.sql
│   │   │   │   └── 006_add_invitations.sql
│   │   │   ├── pool.ts
│   │   │   └── prisma.ts
│   │   ├── generated/
│   │   │   ├── internal/
│   │   │   │   ├── class.ts
│   │   │   │   ├── prismaNamespace.ts
│   │   │   │   └── prismaNamespaceBrowser.ts
│   │   │   ├── models/
│   │   │   │   ├── agent_run_steps.ts
│   │   │   │   ├── agent_runs.ts
│   │   │   │   ├── ai_evaluations.ts
│   │   │   │   ├── ai_proposals.ts
│   │   │   │   ├── audit_log.ts
│   │   │   │   ├── delivery_contracts.ts
│   │   │   │   ├── execution_events.ts
│   │   │   │   ├── execution_history_snapshots.ts
│   │   │   │   ├── execution_plan_edges.ts
│   │   │   │   ├── execution_plan_tasks.ts
│   │   │   │   ├── execution_plans.ts
│   │   │   │   ├── execution_scenario_runs.ts
│   │   │   │   ├── execution_scenarios.ts
│   │   │   │   ├── external_integrations.ts
│   │   │   │   ├── github_accounts.ts
│   │   │   │   ├── github_activity_events.ts
│   │   │   │   ├── github_app_installations.ts
│   │   │   │   ├── github_contributors.ts
│   │   │   │   ├── github_integrations.ts
│   │   │   │   ├── github_issue_claims.ts
│   │   │   │   ├── github_issue_comments.ts
│   │   │   │   ├── github_issue_feedback.ts
│   │   │   │   ├── github_issues.ts
│   │   │   │   ├── github_notifications.ts
│   │   │   │   ├── github_oauth_states.ts
│   │   │   │   ├── github_pull_request_reviews.ts
│   │   │   │   ├── github_pull_requests.ts
│   │   │   │   ├── github_repositories.ts
│   │   │   │   ├── github_repository_contributors.ts
│   │   │   │   ├── github_repository_invite_codes.ts
│   │   │   │   ├── github_repository_members.ts
│   │   │   │   ├── github_saved_issues.ts
│   │   │   │   ├── github_user_contributor_profiles.ts
│   │   │   │   ├── github_webhook_deliveries.ts
│   │   │   │   ├── goals.ts
│   │   │   │   ├── idempotency_records.ts
│   │   │   │   ├── integration_events.ts
│   │   │   │   ├── integration_oauth_states.ts
│   │   │   │   ├── integration_resource_links.ts
│   │   │   │   ├── integration_sync_jobs.ts
│   │   │   │   ├── invitations.ts
│   │   │   │   ├── knowledge_chunks.ts
│   │   │   │   ├── knowledge_documents.ts
│   │   │   │   ├── milestones.ts
│   │   │   │   ├── outcomes.ts
│   │   │   │   ├── projects.ts
│   │   │   │   ├── recovery_jobs.ts
│   │   │   │   ├── recovery_plans.ts
│   │   │   │   ├── refresh_tokens.ts
│   │   │   │   ├── repo_atlas_jobs.ts
│   │   │   │   ├── repo_atlas_snapshots.ts
│   │   │   │   ├── repo_atlas_task_links.ts
│   │   │   │   ├── task_dependencies.ts
│   │   │   │   ├── task_evidence.ts
│   │   │   │   ├── task_status_history.ts
│   │   │   │   ├── task_truth.ts
│   │   │   │   ├── tasks.ts
│   │   │   │   ├── users.ts
│   │   │   │   ├── workspace_event_counters.ts
│   │   │   │   ├── workspace_members.ts
│   │   │   │   └── workspaces.ts
│   │   │   ├── browser.ts
│   │   │   ├── client.ts
│   │   │   ├── commonInputTypes.ts
│   │   │   ├── enums.ts
│   │   │   └── models.ts
│   │   ├── lib/
│   │   │   ├── graph/
│   │   │   │   ├── analytics.ts
│   │   │   │   └── graph.ts
│   │   │   ├── repo-atlas/
│   │   │   │   ├── analyzer.ts
│   │   │   │   ├── archive.ts
│   │   │   │   ├── classification.ts
│   │   │   │   ├── diagram.ts
│   │   │   │   ├── enhance.ts
│   │   │   │   ├── graph-validation.ts
│   │   │   │   ├── http-relationships.ts
│   │   │   │   ├── relationship-labels.ts
│   │   │   │   └── types.ts
│   │   │   ├── AppError.ts
│   │   │   ├── github-links.ts
│   │   │   ├── github-webhook-security.ts
│   │   │   ├── integration-crypto.ts
│   │   │   ├── knowledge-embeddings.ts
│   │   │   ├── redis.ts
│   │   │   ├── resourceAuthorization.ts
│   │   │   ├── routeParam.ts
│   │   │   ├── simulation.ts
│   │   │   └── taskCursor.ts
│   │   ├── middleware/
│   │   │   ├── errorHandler.ts
│   │   │   ├── idempotency.ts
│   │   │   ├── rateLimit.ts
│   │   │   ├── requestId.ts
│   │   │   ├── requestLogger.ts
│   │   │   ├── requireAuth.ts
│   │   │   ├── requirePermission.ts
│   │   │   ├── requireRole.ts
│   │   │   ├── validateBody.ts
│   │   │   └── workspaceContext.ts
│   │   ├── policy/
│   │   │   └── permissionMatrix.ts
│   │   ├── queues/
│   │   │   ├── github-events.ts
│   │   │   ├── notifications.ts
│   │   │   └── repo-atlas.queue.ts
│   │   ├── realtime/
│   │   │   ├── presence.ts
│   │   │   └── server.ts
│   │   ├── repositories/
│   │   │   ├── agent.repository.ts
│   │   │   ├── analytics.repository.ts
│   │   │   ├── integration.repository.ts
│   │   │   ├── invitation.repository.ts
│   │   │   ├── knowledge.repository.ts
│   │   │   ├── project.repository.ts
│   │   │   ├── recovery.repository.ts
│   │   │   ├── refreshToken.repository.ts
│   │   │   ├── repo-atlas.repository.ts
│   │   │   ├── scenario.repository.ts
│   │   │   ├── task.repository.ts
│   │   │   ├── user.repository.ts
│   │   │   └── workspace.repository.ts
│   │   ├── routes/
│   │   │   ├── agent.routes.ts
│   │   │   ├── ai.routes.ts
│   │   │   ├── analytics.routes.ts
│   │   │   ├── auth.routes.ts
│   │   │   ├── delivery-health.routes.ts
│   │   │   ├── execution.routes.ts
│   │   │   ├── github-discovery.routes.ts
│   │   │   ├── github-platform.routes.ts
│   │   │   ├── github.routes.ts
│   │   │   ├── graph.routes.ts
│   │   │   ├── integration.routes.ts
│   │   │   ├── invitation.routes.ts
│   │   │   ├── knowledge.routes.ts
│   │   │   ├── project-summary.routes.ts
│   │   │   ├── project.routes.ts
│   │   │   ├── recovery.routes.ts
│   │   │   ├── repo-atlas.routes.ts
│   │   │   ├── scenario.routes.ts
│   │   │   ├── task.routes.ts
│   │   │   └── workspace.routes.ts
│   │   ├── schemas/
│   │   │   ├── ai.schema.ts
│   │   │   ├── auth.schema.ts
│   │   │   ├── execution.schema.ts
│   │   │   ├── github-discovery.schema.ts
│   │   │   ├── github-platform.schema.ts
│   │   │   ├── github.schema.ts
│   │   │   ├── intelligence.schema.ts
│   │   │   ├── invitation.schema.ts
│   │   │   ├── project.schema.ts
│   │   │   ├── task.schema.ts
│   │   │   └── workspace.schema.ts
│   │   ├── services/
│   │   │   ├── agent.service.ts
│   │   │   ├── ai.service.ts
│   │   │   ├── analytics.service.ts
│   │   │   ├── audit.service.ts
│   │   │   ├── auth.service.ts
│   │   │   ├── delivery-health.service.ts
│   │   │   ├── execution-truth.service.ts
│   │   │   ├── execution.service.ts
│   │   │   ├── github-api.service.ts
│   │   │   ├── github-contributor-profile.service.ts
│   │   │   ├── github-issue-detail.service.ts
│   │   │   ├── github-issue-discovery.service.ts
│   │   │   ├── github-issue-matcher.service.ts
│   │   │   ├── github-oauth.service.ts
│   │   │   ├── github-platform.service.ts
│   │   │   ├── github-saved-issues.service.ts
│   │   │   ├── github-webhook-sync.service.ts
│   │   │   ├── github.service.ts
│   │   │   ├── integrations.service.ts
│   │   │   ├── invitation.service.ts
│   │   │   ├── knowledge.service.ts
│   │   │   ├── project.service.ts
│   │   │   ├── recovery.service.ts
│   │   │   ├── repo-atlas.service.ts
│   │   │   ├── scenario.service.ts
│   │   │   ├── task.service.ts
│   │   │   └── workspace.service.ts
│   │   ├── types/
│   │   │   ├── apiResponse.ts
│   │   │   ├── express.d.ts
│   │   │   ├── project.ts
│   │   │   ├── role.ts
│   │   │   ├── task.ts
│   │   │   └── workspace.ts
│   │   ├── workers/
│   │   │   ├── github-events.worker.ts
│   │   │   ├── integration-sync.worker.ts
│   │   │   ├── notification.worker.ts
│   │   │   ├── recovery.worker.ts
│   │   │   └── repo-atlas.worker.ts
│   │   ├── app.ts
│   │   └── index.ts
│   ├── tests/
│   │   ├── fixtures/
│   │   │   └── repo-atlas/
│   │   │       ├── express-api/
│   │   │       │   ├── src/
│   │   │       │   │   ├── routes/
│   │   │       │   │   │   └── index.ts
│   │   │       │   │   ├── services/
│   │   │       │   │   │   └── users.ts
│   │   │       │   │   └── index.ts
│   │   │       │   ├── expected.json
│   │   │       │   └── package.json
│   │   │       ├── react-app/
│   │   │       │   ├── src/
│   │   │       │   │   ├── components/
│   │   │       │   │   │   └── Navigation.tsx
│   │   │       │   │   ├── App.tsx
│   │   │       │   │   └── main.tsx
│   │   │       │   ├── expected.json
│   │   │       │   └── package.json
│   │   │       └── typescript-monorepo/
│   │   │           ├── packages/
│   │   │           │   ├── api/
│   │   │           │   │   └── src/
│   │   │           │   │       ├── shared/
│   │   │           │   │       │   └── format.ts
│   │   │           │   │       └── client.ts
│   │   │           │   └── web/
│   │   │           │       └── src/
│   │   │           │           └── index.ts
│   │   │           ├── expected.json
│   │   │           └── tsconfig.json
│   │   ├── security/
│   │   │   ├── audit.test.ts
│   │   │   ├── onboarding.test.ts
│   │   │   ├── rbac-escalation.test.ts
│   │   │   ├── rbac.test.ts
│   │   │   ├── tenant.test.ts
│   │   │   └── tokens.test.ts
│   │   ├── unit/
│   │   │   ├── github-issue-discovery.test.ts
│   │   │   ├── github-links.test.ts
│   │   │   ├── github-webhook-security.test.ts
│   │   │   └── repo-atlas.test.ts
│   │   ├── factories.ts
│   │   ├── github-platform-access.test.ts
│   │   ├── github-webhook-reliability.test.ts
│   │   ├── graph.test.ts
│   │   ├── harness.test.ts
│   │   ├── repo-atlas.test.ts
│   │   ├── setup.ts
│   │   ├── task-status-history.test.ts
│   │   └── task-validation.test.ts
│   ├── .dockerignore
│   ├── .env.example
│   ├── .gitignore
│   ├── Dockerfile
│   ├── package-lock.json
│   ├── package.json
│   ├── prisma.config.ts
│   ├── tsconfig.json
│   ├── vitest.config.ts
│   ├── vitest.integration.config.ts
│   └── vitest.unit.config.ts
├── .dockerignore
├── .env.example
├── .gitignore
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── docker-compose.yml
├── Dockerfile.render
├── LICENSE
├── PROJECT_DEEP_ANALYSIS.md
├── README.md
├── render.yaml
└── SECURITY.md
```

## Appendix B — Domain data inventory

The following is a static field inventory from the Prisma schema. A question mark indicates an optional field and square brackets indicate a list. PK and unique markers reflect field-level declarations. Relationship fields are Prisma navigation properties. Session, credential, invitation and other security-specific fields and models are omitted. Consult the schema for complete database declarations and migration SQL for the physical changes.

### projects

`id: String` (PK), `workspace_id: String`, `name: String`, `description: String?`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `tasks: tasks[]`, `outcome_id: String?`, `outcomes: outcomes?` (FK outcome_id → outcomes.id), `dependencies: task_dependencies[]`, `execution_events: execution_events[]`, `task_evidence: task_evidence[]`, `task_truth: task_truth[]`, `ai_proposals: ai_proposals[]`, `execution_history_snapshots: execution_history_snapshots[]`, `execution_scenarios: execution_scenarios[]`, `recovery_plans: recovery_plans[]`, `agent_runs: agent_runs[]`, `integration_events: integration_events[]`, `external_integrations: external_integrations[]`, `execution_scenario_runs: execution_scenario_runs[]`, `ai_evaluations: ai_evaluations[]`.

### tasks

`id: String` (PK), `task_key: String?` (unique), `project_id: String`, `workspace_id: String`, `assigned_to: String?`, `title: String`, `completed: Boolean`, `created_at: DateTime`, `updated_at: DateTime`, `completed_at: DateTime?`, `status: String`, `due_date: DateTime?`, `task_evidence: task_evidence[]`, `execution_events: execution_events[]`, `task_truth: task_truth?`, `users: users?` (FK assigned_to → users.id), `projects: projects` (FK project_id → projects.id), `workspaces: workspaces` (FK workspace_id → workspaces.id), `status_history: task_status_history[]`, `outgoing_dependencies: task_dependencies[]`, `incoming_dependencies: task_dependencies[]`, `plan_snapshots: execution_plan_tasks[]`, `integration_events: integration_events[]`, `integration_resource_links: integration_resource_links[]`.

Model indexes and constraints `index(assigned_to)`, `index(project_id)`, `index(status)`, `index(workspace_id)`, `index(workspace_id, status, due_date)`.

### task_status_history

`id: String` (PK), `task_id: String`, `workspace_id: String`, `from_status: String?`, `to_status: String`, `changed_by: String`, `changed_at: DateTime`, `tasks: tasks` (FK task_id → tasks.id), `workspaces: workspaces` (FK workspace_id → workspaces.id), `users: users` (FK changed_by → users.id).

Model indexes and constraints `index(task_id, changed_at)`, `index(workspace_id, changed_at)`.

### users

`id: String` (PK), `email: String` (unique), `name: String`, `email_verified: Boolean`, `github_user_id: BigInt?` (unique), `github_username: String?`, `github_display_name: String?`, `github_avatar_url: String?`, `github_profile_url: String?`, `created_at: DateTime`, `tasks: tasks[]`, `workspace_members: workspace_members[]`, `task_status_changes: task_status_history[]`, `execution_history_snapshots: execution_history_snapshots[]`, `execution_scenarios: execution_scenarios[]`, `recovery_plans_created: recovery_plans[]`, `recovery_plans_decided: recovery_plans[]`, `agent_runs: agent_runs[]`, `knowledge_documents: knowledge_documents[]`, `external_integrations: external_integrations[]`, `integration_sync_jobs: integration_sync_jobs[]`, `github_repositories_connected: github_repositories[]`, `github_repository_memberships: github_repository_members[]`, `github_issue_claims_requested: github_issue_claims[]`, `github_issue_claims_decided: github_issue_claims[]`, `github_notifications: github_notifications[]`, `github_contributor: github_contributors?`, `github_contributor_profile: github_user_contributor_profiles?`, `github_saved_issues: github_saved_issues[]`, `repo_atlas_task_links: repo_atlas_task_links[]`, `github_issue_feedback: github_issue_feedback[]`, `repo_atlas_jobs: repo_atlas_jobs[]`.

### workspace_members

`id: String` (PK), `user_id: String`, `workspace_id: String`, `role: String`, `created_at: DateTime`, `users: users` (FK user_id → users.id), `workspaces: workspaces` (FK workspace_id → workspaces.id).

Model indexes and constraints `unique(user_id, workspace_id)`.

### outcomes

`id: String` (PK), `workspace_id: String`, `name: String`, `description: String?`, `success_criteria: Json`, `target_date: DateTime?`, `owner_id: String?`, `created_by: String`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `goals: goals[]`, `projects: projects[]`, `delivery_contracts: delivery_contracts[]`, `execution_plans: execution_plans[]`.

Model indexes and constraints `index(workspace_id, target_date)`.

### goals

`id: String` (PK), `workspace_id: String`, `outcome_id: String`, `name: String`, `success_criteria: Json`, `target_date: DateTime?`, `created_at: DateTime`, `outcomes: outcomes` (FK outcome_id → outcomes.id), `workspaces: workspaces` (FK workspace_id → workspaces.id), `milestones: milestones[]`.

Model indexes and constraints `index(workspace_id, outcome_id)`.

### milestones

`id: String` (PK), `workspace_id: String`, `goal_id: String`, `name: String`, `due_date: DateTime?`, `status: String`, `created_at: DateTime`, `goals: goals` (FK goal_id → goals.id), `workspaces: workspaces` (FK workspace_id → workspaces.id).

Model indexes and constraints `index(workspace_id, goal_id, due_date)`.

### task_dependencies

`id: String` (PK), `workspace_id: String`, `project_id: String`, `predecessor_task_id: String`, `successor_task_id: String`, `dependency_type: String`, `created_by: String`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `predecessor: tasks` (FK predecessor_task_id → tasks.id), `successor: tasks` (FK successor_task_id → tasks.id).

Model indexes and constraints `unique(predecessor_task_id, successor_task_id)`, `index(workspace_id, project_id)`.

### delivery_contracts

`id: String` (PK), `workspace_id: String`, `outcome_id: String`, `version: Int`, `scope: String`, `deadline: DateTime?`, `constraints: Json`, `acceptance_criteria: Json`, `owner_id: String?`, `created_by: String`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `outcomes: outcomes` (FK outcome_id → outcomes.id).

Model indexes and constraints `unique(outcome_id, version)`, `index(workspace_id, outcome_id, version)`.

### execution_plans

`id: String` (PK), `workspace_id: String`, `outcome_id: String`, `contract_id: String?`, `version: Int`, `created_by: String`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `outcomes: outcomes` (FK outcome_id → outcomes.id), `tasks: execution_plan_tasks[]`, `edges: execution_plan_edges[]`.

Model indexes and constraints `unique(outcome_id, version)`, `index(workspace_id, outcome_id, version)`.

### execution_plan_tasks

`id: String` (PK), `plan_id: String`, `task_id: String?`, `task_title: String`, `planned_start: DateTime?`, `planned_end: DateTime?`, `duration_days: Int`, `order_index: Int`, `plans: execution_plans` (FK plan_id → execution_plans.id), `tasks: tasks?` (FK task_id → tasks.id).

Model indexes and constraints `unique(plan_id, task_id)`, `index(plan_id, order_index)`.

### execution_plan_edges

`id: String` (PK), `plan_id: String`, `predecessor_task_id: String`, `predecessor_title: String`, `successor_task_id: String`, `successor_title: String`, `dependency_type: String`, `plans: execution_plans` (FK plan_id → execution_plans.id).

Model indexes and constraints `unique(plan_id, predecessor_task_id, successor_task_id)`, `index(plan_id)`.

### workspace_event_counters

`workspace_id: String` (PK), `sequence: BigInt`, `workspaces: workspaces` (FK workspace_id → workspaces.id).

### workspaces

`id: String` (PK), `name: String`, `created_at: DateTime`, `projects: projects[]`, `tasks: tasks[]`, `workspace_members: workspace_members[]`, `task_status_history: task_status_history[]`, `outcomes: outcomes[]`, `goals: goals[]`, `milestones: milestones[]`, `task_dependencies: task_dependencies[]`, `delivery_contracts: delivery_contracts[]`, `execution_plans: execution_plans[]`, `event_counter: workspace_event_counters?`, `github_repositories: github_repositories[]`, `github_activity_events: github_activity_events[]`, `execution_events: execution_events[]`, `task_evidence: task_evidence[]`, `task_truth: task_truth[]`, `ai_proposals: ai_proposals[]`, `execution_history_snapshots: execution_history_snapshots[]`, `execution_scenarios: execution_scenarios[]`, `execution_scenario_runs: execution_scenario_runs[]`, `recovery_plans: recovery_plans[]`, `recovery_jobs: recovery_jobs[]`, `agent_runs: agent_runs[]`, `knowledge_documents: knowledge_documents[]`, `knowledge_chunks: knowledge_chunks[]`, `external_integrations: external_integrations[]`, `integration_events: integration_events[]`, `integration_sync_jobs: integration_sync_jobs[]`, `ai_evaluations: ai_evaluations[]`, `integration_resource_links: integration_resource_links[]`, `repo_atlas_snapshots: repo_atlas_snapshots[]`, `repo_atlas_jobs: repo_atlas_jobs[]`.

### audit_log

`id: String` (PK), `workspace_id: String?`, `actor_id: String?`, `action: String`, `target_type: String`, `target_id: String?`, `metadata: Json`, `created_at: DateTime`.

Model indexes and constraints `index(workspace_id, created_at)`, `index(actor_id, created_at)`, `index(action, created_at)`.

### execution_events

`id: String` (PK), `workspace_id: String`, `project_id: String`, `task_id: String?`, `integration_id: String`, `source: String`, `external_id: String`, `event_type: String`, `action: String?`, `actor: String?`, `title: String`, `body: String?`, `url: String?`, `branch: String?`, `occurred_at: DateTime`, `link_confidence: Float`, `metadata: Json`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `tasks: tasks?` (FK task_id → tasks.id).

Model indexes and constraints `unique(source, external_id)`, `index(workspace_id, occurred_at(sort: Desc))`, `index(project_id, occurred_at(sort: Desc))`, `index(task_id, occurred_at(sort: Desc))`.

### task_evidence

`id: String` (PK), `workspace_id: String`, `project_id: String`, `task_id: String`, `event_id: String`, `evidence_type: String`, `observed_status: String`, `confidence: Float`, `explanation: String`, `provenance: Json`, `captured_at: DateTime`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `tasks: tasks` (FK task_id → tasks.id).

Model indexes and constraints `unique(task_id, event_id)`, `index(workspace_id, task_id, captured_at(sort: Desc))`.

### task_truth

`task_id: String` (PK), `workspace_id: String`, `project_id: String`, `declared_status: String`, `observed_status: String`, `confidence: Float`, `explanation: String`, `evidence_count: Int`, `reconciled_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `tasks: tasks` (FK task_id → tasks.id).

Model indexes and constraints `index(workspace_id, project_id, observed_status)`.

### ai_proposals

`id: String` (PK), `workspace_id: String`, `project_id: String`, `created_by: String`, `kind: String`, `payload: Json`, `status: String`, `decided_by: String?`, `created_at: DateTime`, `decided_at: DateTime?`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id).

Model indexes and constraints `index(workspace_id, project_id, status, created_at)`.

### execution_history_snapshots

`id: String` (PK), `workspace_id: String`, `project_id: String`, `captured_by: String`, `snapshot: Json`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `users: users` (FK captured_by → users.id).

Model indexes and constraints `index(workspace_id, project_id, created_at(sort: Desc))`.

### execution_scenarios

`id: String` (PK), `workspace_id: String`, `project_id: String`, `created_by: String`, `name: String`, `changes: Json`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `users: users` (FK created_by → users.id), `runs: execution_scenario_runs[]`.

Model indexes and constraints `index(workspace_id, project_id, created_at(sort: Desc))`.

### execution_scenario_runs

`id: String` (PK), `scenario_id: String`, `workspace_id: String`, `project_id: String`, `input_snapshot: Json`, `result: Json`, `created_at: DateTime`, `scenarios: execution_scenarios` (FK scenario_id → execution_scenarios.id), `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id).

Model indexes and constraints `index(workspace_id, project_id, created_at(sort: Desc))`.

### recovery_plans

`id: String` (PK), `workspace_id: String`, `project_id: String`, `created_by: String`, `name: String`, `status: String`, `root_cause: Json`, `options: Json`, `selected_option_key: String?`, `decided_by: String?`, `decided_at: DateTime?`, `verification: Json?`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `creator: users` (FK created_by → users.id), `decider: users?` (FK decided_by → users.id), `jobs: recovery_jobs[]`.

Model indexes and constraints `index(workspace_id, project_id, status, created_at(sort: Desc))`.

### agent_runs

`id: String` (PK), `workspace_id: String`, `project_id: String`, `requested_by: String`, `agent_type: String`, `status: String`, `input: Json`, `result: Json?`, `budget_limit: Int`, `budget_used: Int`, `idempotency_key: String?`, `created_at: DateTime`, `finished_at: DateTime?`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `users: users` (FK requested_by → users.id), `steps: agent_run_steps[]`, `evaluations: ai_evaluations[]`.

Model indexes and constraints `unique(workspace_id, requested_by, idempotency_key)`, `index(workspace_id, project_id, created_at(sort: Desc))`.

### agent_run_steps

`id: String` (PK), `run_id: String`, `step_index: Int`, `agent_role: String`, `status: String`, `input: Json`, `result: Json?`, `citations: Json`, `started_at: DateTime`, `finished_at: DateTime?`, `runs: agent_runs` (FK run_id → agent_runs.id).

Model indexes and constraints `unique(run_id, step_index)`, `index(run_id, started_at)`.

### knowledge_documents

`id: String` (PK), `workspace_id: String`, `created_by: String`, `title: String`, `source_type: String`, `source_url: String?`, `content: String`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `users: users` (FK created_by → users.id), `chunks: knowledge_chunks[]`.

Model indexes and constraints `index(workspace_id, created_at(sort: Desc))`.

### knowledge_chunks

`id: String` (PK), `workspace_id: String`, `document_id: String`, `chunk_index: Int`, `heading: String?`, `content: String`, `embedding: Json?`, `search_vector: Unsupported`, `embedding_vector: Unsupported`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `documents: knowledge_documents` (FK document_id → knowledge_documents.id).

Model indexes and constraints `unique(document_id, chunk_index)`, `index(workspace_id, document_id)`.

### external_integrations

`id: String` (PK), `workspace_id: String`, `project_id: String?`, `created_by: String`, `provider: String`, `external_account_id: String`, `display_name: String`, `base_url: String?`, `credentials_ciphertext: String?`, `config: Json`, `status: String`, `last_synced_at: DateTime?`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects?` (FK project_id → projects.id), `users: users` (FK created_by → users.id), `events: integration_events[]`, `sync_jobs: integration_sync_jobs[]`.

Model indexes and constraints `unique(workspace_id, provider, external_account_id)`, `index(workspace_id, provider, status)`.

### integration_events

`id: String` (PK), `workspace_id: String`, `project_id: String`, `integration_id: String`, `task_id: String?`, `provider: String`, `external_id: String`, `event_type: String`, `actor: String?`, `title: String`, `body: String?`, `url: String?`, `occurred_at: DateTime`, `metadata: Json`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects` (FK project_id → projects.id), `integrations: external_integrations` (FK integration_id → external_integrations.id), `tasks: tasks?` (FK task_id → tasks.id).

Model indexes and constraints `unique(integration_id, external_id)`, `index(workspace_id, project_id, occurred_at(sort: Desc))`.

### integration_resource_links

`id: String` (PK), `workspace_id: String`, `task_id: String`, `provider: String`, `external_id: String`, `external_url: String?`, `created_at: DateTime`, `tasks: tasks` (FK task_id → tasks.id), `workspaces: workspaces` (FK workspace_id → workspaces.id).

Model indexes and constraints `unique(workspace_id, provider, external_id)`, `index(workspace_id, task_id)`.

### recovery_jobs

`id: String` (PK), `plan_id: String` (unique), `workspace_id: String`, `status: String`, `attempts: Int`, `available_at: DateTime`, `locked_at: DateTime?`, `last_error: String?`, `created_at: DateTime`, `plans: recovery_plans` (FK plan_id → recovery_plans.id), `workspaces: workspaces` (FK workspace_id → workspaces.id).

Model indexes and constraints `index(status, available_at)`.

### ai_evaluations

`id: String` (PK), `workspace_id: String`, `project_id: String?`, `run_id: String?`, `case_key: String`, `passed: Boolean`, `metrics: Json`, `latency_ms: Int?`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `projects: projects?` (FK project_id → projects.id), `runs: agent_runs?` (FK run_id → agent_runs.id).

Model indexes and constraints `index(workspace_id, created_at(sort: Desc))`.

### integration_sync_jobs

`id: String` (PK), `workspace_id: String`, `integration_id: String`, `requested_by: String`, `status: String`, `attempts: Int`, `available_at: DateTime`, `locked_at: DateTime?`, `error_code: String?`, `result: Json?`, `created_at: DateTime`, `finished_at: DateTime?`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `integrations: external_integrations` (FK integration_id → external_integrations.id), `requester: users` (FK requested_by → users.id).

Model indexes and constraints `index(status, available_at)`, `index(integration_id, created_at(sort: Desc))`.

### github_repositories

`id: String` (PK), `workspace_id: String`, `connected_by: String`, `installation_id: BigInt?`, `github_id: BigInt`, `owner_login: String`, `name: String`, `full_name: String`, `description: String?`, `default_branch: String?`, `visibility: String`, `html_url: String`, `sync_state: String`, `last_synced_at: DateTime?`, `last_sync_error: String?`, `created_at: DateTime`, `updated_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `connector: users` (FK connected_by → users.id), `issues: github_issues[]`, `pull_requests: github_pull_requests[]`, `contributors: github_repository_contributors[]`, `members: github_repository_members[]`, `activity_events: github_activity_events[]`, `repo_atlas_snapshots: repo_atlas_snapshots[]`, `repo_atlas_jobs: repo_atlas_jobs[]`.

Model indexes and constraints `unique(workspace_id, github_id)`, `index(workspace_id, updated_at(sort: Desc))`, `index(full_name)`.

### github_repository_members

`repository_id: String`, `user_id: String`, `role: String`, `can_create_issues: Boolean`, `can_manage_settings: Boolean`, `joined_at: DateTime`, `repositories: github_repositories` (FK repository_id → github_repositories.id), `users: users` (FK user_id → users.id).

Model indexes and constraints `id(repository_id, user_id)`, `index(user_id, joined_at(sort: Desc))`.

### github_issue_claims

`id: String` (PK), `issue_id: String`, `requester_id: String`, `status: String`, `message: String?`, `decided_by: String?`, `decision_note: String?`, `created_at: DateTime`, `decided_at: DateTime?`, `issues: github_issues` (FK issue_id → github_issues.id), `requester: users` (FK requester_id → users.id), `decider: users?` (FK decided_by → users.id).

Model indexes and constraints `index(issue_id, status, created_at(sort: Desc))`, `index(requester_id, status, created_at(sort: Desc))`.

### github_notifications

`id: String` (PK), `user_id: String`, `type: String`, `title: String`, `body: String?`, `href: String?`, `metadata: Json`, `read_at: DateTime?`, `created_at: DateTime`, `users: users` (FK user_id → users.id).

Model indexes and constraints `index(user_id, read_at, created_at(sort: Desc))`.

### github_contributors

`id: String` (PK), `github_user_id: BigInt` (unique), `login: String`, `display_name: String?`, `avatar_url: String?`, `profile_url: String`, `user_id: String?` (unique), `first_seen_at: DateTime`, `last_seen_at: DateTime`, `users: users?` (FK user_id → users.id), `repositories: github_repository_contributors[]`, `authored_issues: github_issues[]`, `authored_prs: github_pull_requests[]`, `reviews: github_pull_request_reviews[]`, `issue_comments: github_issue_comments[]`, `activity_events: github_activity_events[]`.

### github_repository_contributors

`repository_id: String`, `contributor_id: String`, `contribution_count: Int`, `issues_opened: Int`, `prs_opened: Int`, `prs_merged: Int`, `reviews_submitted: Int`, `last_contributed_at: DateTime?`, `repositories: github_repositories` (FK repository_id → github_repositories.id), `contributors: github_contributors` (FK contributor_id → github_contributors.id).

Model indexes and constraints `id(repository_id, contributor_id)`, `index(contributor_id, last_contributed_at(sort: Desc))`.

### github_issues

`id: String` (PK), `repository_id: String`, `github_id: BigInt`, `number: Int`, `title: String`, `body: String?`, `author_contributor_id: String?`, `author_login: String?`, `author_avatar_url: String?`, `author_profile_url: String?`, `assignees: Json`, `labels: Json`, `milestone_title: String?`, `priority: String?`, `state: String`, `created_at: DateTime`, `updated_at: DateTime`, `closed_at: DateTime?`, `html_url: String`, `repositories: github_repositories` (FK repository_id → github_repositories.id), `author: github_contributors?` (FK author_contributor_id → github_contributors.id), `comments: github_issue_comments[]`, `claims: github_issue_claims[]`, `code_links: repo_atlas_task_links[]`.

Model indexes and constraints `unique(repository_id, github_id)`, `unique(repository_id, number)`, `index(repository_id, state, updated_at(sort: Desc))`, `index(author_contributor_id, updated_at(sort: Desc))`.

### github_issue_comments

`id: String` (PK), `issue_id: String`, `github_id: BigInt` (unique), `author_contributor_id: String?`, `author_login: String?`, `author_avatar_url: String?`, `body: String`, `html_url: String`, `created_at: DateTime`, `updated_at: DateTime`, `issues: github_issues` (FK issue_id → github_issues.id), `author: github_contributors?` (FK author_contributor_id → github_contributors.id).

Model indexes and constraints `index(issue_id, created_at)`.

### github_pull_requests

`id: String` (PK), `repository_id: String`, `github_id: BigInt`, `number: Int`, `title: String`, `body: String?`, `author_contributor_id: String?`, `author_login: String?`, `author_avatar_url: String?`, `author_profile_url: String?`, `head_branch: String`, `base_branch: String`, `is_draft: Boolean`, `state: String`, `is_merged: Boolean`, `merge_status: String`, `review_status: String`, `requested_reviewers: Json`, `linked_issues: Json`, `commits_count: Int`, `additions: Int`, `deletions: Int`, `created_at: DateTime`, `updated_at: DateTime`, `merged_at: DateTime?`, `closed_at: DateTime?`, `html_url: String`, `repositories: github_repositories` (FK repository_id → github_repositories.id), `author: github_contributors?` (FK author_contributor_id → github_contributors.id), `reviews: github_pull_request_reviews[]`.

Model indexes and constraints `unique(repository_id, github_id)`, `unique(repository_id, number)`, `index(repository_id, state, updated_at(sort: Desc))`, `index(author_contributor_id, updated_at(sort: Desc))`.

### github_pull_request_reviews

`id: String` (PK), `pull_request_id: String`, `github_id: BigInt` (unique), `reviewer_contributor_id: String?`, `reviewer_login: String?`, `reviewer_avatar_url: String?`, `state: String`, `body: String?`, `submitted_at: DateTime?`, `html_url: String?`, `pull_requests: github_pull_requests` (FK pull_request_id → github_pull_requests.id), `reviewer: github_contributors?` (FK reviewer_contributor_id → github_contributors.id).

Model indexes and constraints `index(pull_request_id, submitted_at(sort: Desc))`.

### github_activity_events

`id: String` (PK), `workspace_id: String`, `repository_id: String`, `delivery_id: String` (unique), `event_type: String`, `action: String?`, `entity_type: String?`, `entity_number: Int?`, `actor_contributor_id: String?`, `actor_login: String?`, `actor_avatar_url: String?`, `title: String`, `body: String?`, `html_url: String?`, `occurred_at: DateTime`, `created_at: DateTime`, `workspaces: workspaces` (FK workspace_id → workspaces.id), `repositories: github_repositories` (FK repository_id → github_repositories.id), `actor: github_contributors?` (FK actor_contributor_id → github_contributors.id).

Model indexes and constraints `index(workspace_id, occurred_at(sort: Desc))`, `index(repository_id, occurred_at(sort: Desc))`, `index(entity_type, entity_number)`.

### github_user_contributor_profiles

`id: String` (PK), `user_id: String` (unique), `technologies: Json`, `topics: Json`, `experience_level: String`, `learning_goals: Json`, `preferred_issue_types: Json`, `experience_summary: String?`, `inferred_from_github: Boolean`, `last_synced_at: DateTime?`, `created_at: DateTime`, `updated_at: DateTime`, `users: users` (FK user_id → users.id).

Model indexes and constraints `index(user_id)`.

### github_saved_issues

`id: String` (PK), `user_id: String`, `issue_key: String`, `github_id: String?`, `repository_owner: String`, `repository_name: String`, `repository_full_name: String`, `number: Int`, `title: String`, `body_snippet: String?`, `html_url: String`, `state: String`, `language: String?`, `labels: Json`, `author_login: String?`, `author_avatar_url: String?`, `comments_count: Int`, `reactions_count: Int`, `is_assigned: Boolean`, `match_reason: String?`, `created_at: DateTime`, `updated_at: DateTime`, `users: users` (FK user_id → users.id).

Model indexes and constraints `unique(user_id, issue_key)`, `index(user_id, created_at(sort: Desc))`.

### github_issue_feedback

`id: String` (PK), `user_id: String`, `issue_key: String`, `feedback_type: String`, `reason: String?`, `created_at: DateTime`, `users: users` (FK user_id → users.id).

Model indexes and constraints `index(user_id, issue_key)`.

### repo_atlas_snapshots

`id: String` (PK), `repository_id: String?`, `workspace_id: String?`, `owner_login: String`, `repository_name: String`, `commit_sha: String`, `graph: Json`, `analysis_mode: String`, `warnings: Json`, `created_at: DateTime`, `repositories: github_repositories?` (FK repository_id → github_repositories.id), `workspaces: workspaces?` (FK workspace_id → workspaces.id), `jobs: repo_atlas_jobs[]`.

Model indexes and constraints `unique(repository_id, commit_sha)`, `index(owner_login, repository_name, commit_sha)`, `index(workspace_id, created_at(sort: Desc))`.

### repo_atlas_task_links

`id: String` (PK), `issue_id: String`, `created_by: String`, `module_id: String`, `file_path: String`, `created_at: DateTime`, `issues: github_issues` (FK issue_id → github_issues.id), `users: users` (FK created_by → users.id).

Model indexes and constraints `unique(issue_id, file_path)`, `index(created_by, created_at(sort: Desc))`.

### repo_atlas_jobs

`id: String` (PK), `active_key: String?` (unique), `rerun_requested: Boolean`, `repository_id: String?`, `workspace_id: String?`, `requested_by: String?`, `owner_login: String`, `repository_name: String`, `commit_sha: String?`, `status: String`, `stage: String`, `error_message: String?`, `snapshot_id: String?`, `created_at: DateTime`, `updated_at: DateTime`, `finished_at: DateTime?`, `repositories: github_repositories?` (FK repository_id → github_repositories.id), `workspaces: workspaces?` (FK workspace_id → workspaces.id), `requester: users?` (FK requested_by → users.id), `snapshot: repo_atlas_snapshots?` (FK snapshot_id → repo_atlas_snapshots.id).

Model indexes and constraints `index(repository_id, created_at(sort: Desc))`, `index(workspace_id, created_at(sort: Desc))`, `index(status, updated_at)`.

61 models were declared in total. 51 models are represented above after the stated exclusions.

## Appendix C — Application route inventory

Each row comes from a route declaration and its mount point in `server/src/app.ts`. Parameters beginning with a colon are path parameters. A named schema identifies the body validator when one is attached. Controllers provide the remaining query, response, and error details. Authentication, invitation and other access-specific endpoints are excluded. These declarations were not exercised.

### workspace

`server/src/routes/workspace.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces` | `inline handler` | `—` | 22 |
| PATCH | `/api/workspaces/:workspaceId` | `inline handler` | `UpdateWorkspaceSchema` | 28 |
| POST | `/api/workspaces` | `inline handler` | `CreateWorkspaceSchema` | 37 |
| GET | `/api/workspaces/:workspaceId/me` | `inline handler` | `—` | 44 |
| GET | `/api/workspaces/:workspaceId/overview` | `inline handler` | `—` | 51 |
| DELETE | `/api/workspaces/:workspaceId` | `inline handler` | `—` | 66 |

### project

`server/src/routes/project.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects` | `inline handler` | `—` | 20 |
| POST | `/api/workspaces/:workspaceId/projects` | `inline handler` | `CreateProjectSchema` | 27 |
| DELETE | `/api/workspaces/:workspaceId/projects/:projectId` | `inline handler` | `—` | 37 |
| PATCH | `/api/workspaces/:workspaceId/projects/:projectId/outcome` | `updateProjectOutcome` | `LinkProjectOutcomeSchema` | 45 |

### project-summary

`server/src/routes/project-summary.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/projects/summary/metrics` | `inline handler` | `—` | 9 |
| GET | `/api/projects/:projectId/summary` | `inline handler` | `—` | 13 |

### task

`server/src/routes/task.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/projects/:projectId/tasks` | `inline handler` | `—` | 22 |
| POST | `/api/projects/:projectId/tasks` | `inline handler` | `CreateTaskSchema` | 29 |
| PATCH | `/api/projects/:projectId/tasks/:taskId` | `inline handler` | `UpdateTaskSchema` | 39 |

### github

`server/src/routes/github.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/integrations/github` | `listIntegrations` | `—` | 13 |
| POST | `/api/workspaces/:workspaceId/integrations/github` | `addIntegration` | `GithubIntegrationSchema` | 14 |
| DELETE | `/api/workspaces/:workspaceId/integrations/github/:integrationId` | `removeIntegration` | `—` | 15 |

### github-platform

`server/src/routes/github-platform.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/github/notifications` | `getGithubNotifications` | `—` | 53 |
| PATCH | `/api/github/notifications/:notificationId/read` | `patchGithubNotificationRead` | `—` | 54 |
| POST | `/api/github/notifications/read-all` | `postGithubNotificationsRead` | `—` | 55 |
| GET | `/api/workspaces/:workspaceId/github/overview` | `getGithubOverview` | `—` | 57 |
| GET | `/api/workspaces/:workspaceId/github/repositories/available` | `getAvailableGithubRepositories` | `—` | 58 |
| GET | `/api/workspaces/:workspaceId/github/repositories` | `getConnectedGithubRepositories` | `—` | 59 |
| POST | `/api/workspaces/:workspaceId/github/repositories` | `postGithubRepository` | `ConnectGithubRepositorySchema` | 60 |
| DELETE | `/api/workspaces/:workspaceId/github/repositories/:repositoryId` | `deleteGithubRepository` | `—` | 61 |
| POST | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/sync` | `postGithubRepositorySync` | `—` | 62 |
| GET | `/api/workspaces/:workspaceId/github/issues` | `getGithubIssues` | `—` | 70 |
| POST | `/api/workspaces/:workspaceId/github/issues` | `postGithubIssue` | `CreateGithubIssueSchema` | 71 |
| GET | `/api/workspaces/:workspaceId/github/issues/:issueId` | `getGithubIssueDetail` | `—` | 72 |
| POST | `/api/workspaces/:workspaceId/github/issues/:issueId/comments` | `postGithubIssueComment` | `CreateGithubIssueCommentSchema` | 73 |
| GET | `/api/workspaces/:workspaceId/github/issues/:issueId/claims` | `getGithubIssueClaims` | `—` | 74 |
| POST | `/api/workspaces/:workspaceId/github/issues/:issueId/claims` | `postGithubIssueClaim` | `RequestGithubIssueClaimSchema` | 75 |
| POST | `/api/workspaces/:workspaceId/github/issues/:issueId/claims/:claimId/decision` | `postGithubIssueClaimDecision` | `DecideGithubIssueClaimSchema` | 76 |
| POST | `/api/workspaces/:workspaceId/github/issues/:issueId/resolve` | `postGithubIssueResolve` | `—` | 77 |
| GET | `/api/workspaces/:workspaceId/github/pull-requests` | `getGithubPullRequests` | `—` | 79 |
| POST | `/api/workspaces/:workspaceId/github/pull-requests/:pullRequestId/merge` | `postGithubPullRequestMerge` | `MergeGithubPullRequestSchema` | 80 |
| GET | `/api/workspaces/:workspaceId/github/contributors` | `getGithubContributors` | `—` | 82 |
| GET | `/api/workspaces/:workspaceId/github/contributors/:contributorId` | `getGithubContributorProfile` | `—` | 83 |
| GET | `/api/workspaces/:workspaceId/github/activity` | `getGithubActivity` | `—` | 84 |

### github-discovery

`server/src/routes/github-discovery.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/github/discovery/issues` | `getDiscoveryIssues` | `—` | 20 |
| GET | `/api/github/discovery/profile` | `getContributorProfile` | `—` | 21 |
| PUT | `/api/github/discovery/profile` | `putContributorProfile` | `—` | 22 |
| POST | `/api/github/discovery/profile/sync` | `postContributorProfileSync` | `—` | 23 |
| GET | `/api/github/discovery/issues/:owner/:repo/:number` | `getIssueDetail` | `—` | 24 |
| GET | `/api/github/discovery/saved` | `getSavedIssues` | `—` | 25 |
| POST | `/api/github/discovery/saved` | `postSaveIssue` | `—` | 26 |
| DELETE | `/api/github/discovery/saved/:issueKey` | `deleteSaveIssue` | `—` | 27 |
| POST | `/api/github/discovery/feedback` | `postIssueFeedback` | `—` | 28 |

### repo-atlas

`server/src/routes/repo-atlas.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture` | `getConnectedRepoAtlas` | `—` | 7 |
| POST | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/generate` | `postConnectedRepoAtlas` | `—` | 8 |
| POST | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/export` | `postRepositoryContextExport` | `—` | 9 |
| GET | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links` | `getRepositoryTaskCodeLinks` | `—` | 10 |
| PUT | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/issues/:issueNumber/code-links` | `putRepositoryTaskCodeLinks` | `—` | 11 |
| GET | `/api/workspaces/:workspaceId/github/architecture/jobs/:jobId` | `getRepoAtlasJobStatus` | `—` | 12 |
| GET | `/api/github/public/:owner/:name/architecture` | `getPublicRepoAtlas` | `—` | 13 |
| POST | `/api/github/public/:owner/:name/architecture/generate` | `postPublicRepoAtlas` | `—` | 14 |

### execution

`server/src/routes/execution.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/outcomes` | `getOutcomes` | `—` | 10 |
| POST | `/api/workspaces/:workspaceId/outcomes` | `postOutcome` | `CreateOutcomeSchema` | 11 |
| PATCH | `/api/workspaces/:workspaceId/outcomes/:outcomeId` | `patchOutcome` | `UpdateOutcomeSchema` | 12 |
| DELETE | `/api/workspaces/:workspaceId/outcomes/:outcomeId` | `removeOutcome` | `—` | 13 |
| POST | `/api/workspaces/:workspaceId/outcomes/:outcomeId/goals` | `postGoal` | `CreateGoalSchema` | 14 |
| PATCH | `/api/workspaces/:workspaceId/goals/:goalId` | `patchGoal` | `UpdateGoalSchema` | 15 |
| DELETE | `/api/workspaces/:workspaceId/goals/:goalId` | `removeGoal` | `—` | 16 |
| POST | `/api/workspaces/:workspaceId/goals/:goalId/milestones` | `postMilestone` | `CreateMilestoneSchema` | 17 |
| PATCH | `/api/workspaces/:workspaceId/milestones/:milestoneId` | `patchMilestone` | `UpdateMilestoneSchema` | 18 |
| DELETE | `/api/workspaces/:workspaceId/milestones/:milestoneId` | `removeMilestone` | `—` | 19 |
| POST | `/api/workspaces/:workspaceId/outcomes/:outcomeId/contracts` | `postContract` | `CreateContractSchema` | 20 |
| POST | `/api/workspaces/:workspaceId/outcomes/:outcomeId/plans` | `postPlan` | `CreatePlanSchema` | 21 |

### graph

`server/src/routes/graph.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/projects/:projectId/graph` | `getGraph` | `—` | 10 |
| POST | `/api/projects/:projectId/dependencies` | `postDependency` | `CreateDependencySchema` | 11 |
| DELETE | `/api/projects/:projectId/dependencies/:dependencyId` | `removeDependency` | `—` | 12 |

### delivery-health

`server/src/routes/delivery-health.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/health` | `getHealth` | `—` | 8 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/timeline` | `getTimeline` | `—` | 9 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/truth` | `getProjectTruth` | `—` | 10 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/evidence` | `getTaskEvidence` | `—` | 11 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/truth/reconcile` | `reconcile` | `—` | 12 |

### ai

`server/src/routes/ai.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/ai/analysis` | `postProjectAnalysis` | `AnalyzeProjectSchema` | 12 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/ai/proposals` | `getProposals` | `—` | 13 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/ai/proposals` | `postProposal` | `CreateProposalSchema` | 14 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/ai/proposals/:proposalId/decision` | `postProposalDecision` | `ProposalDecisionSchema` | 15 |

### analytics

`server/src/routes/analytics.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/analytics` | `getAnalytics` | `—` | 9 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/analytics/history` | `getAnalyticsHistory` | `—` | 10 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/analytics/snapshots` | `postAnalyticsSnapshot` | `—` | 11 |

### scenario

`server/src/routes/scenario.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/scenarios` | `getScenarios` | `—` | 11 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/scenarios` | `postScenario` | `CreateScenarioSchema` | 12 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/scenarios/:scenarioId/run` | `postScenarioRun` | `—` | 13 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/scenarios/:scenarioId/runs` | `getScenarioRuns` | `—` | 14 |

### recovery

`server/src/routes/recovery.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/recovery-plans` | `getRecoveryPlanList` | `—` | 11 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/recovery-plans` | `postRecoveryPlan` | `CreateRecoveryPlanSchema` | 12 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/recovery-plans/:planId/decision` | `postRecoveryDecision` | `DecideRecoveryPlanSchema` | 13 |

### agent

`server/src/routes/agent.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/agents/runs` | `getAgentRuns` | `—` | 10 |
| POST | `/api/workspaces/:workspaceId/projects/:projectId/agents/runs` | `postAgentRun` | `CreateAgentRunSchema` | 11 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/agents/runs/:runId` | `getAgentRun` | `—` | 12 |

### knowledge

`server/src/routes/knowledge.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/knowledge/documents` | `getDocuments` | `—` | 11 |
| POST | `/api/workspaces/:workspaceId/knowledge/documents` | `postDocument` | `CreateKnowledgeDocumentSchema` | 12 |
| DELETE | `/api/workspaces/:workspaceId/knowledge/documents/:documentId` | `deleteDocument` | `—` | 13 |
| POST | `/api/workspaces/:workspaceId/knowledge/search` | `postSearch` | `SearchKnowledgeSchema` | 14 |

### integration

`server/src/routes/integration.routes.ts`.

| Method | Path | Handler | Body schema | Line |
| --- | --- | --- | --- | --- |
| GET | `/api/workspaces/:workspaceId/integrations/available` | `getIntegrationCatalog` | `—` | 11 |
| GET | `/api/workspaces/:workspaceId/integrations` | `getIntegrations` | `—` | 12 |
| POST | `/api/workspaces/:workspaceId/integrations/:provider/start` | `postIntegrationStart` | `StartIntegrationSchema` | 13 |
| DELETE | `/api/workspaces/:workspaceId/integrations/:integrationId` | `deleteIntegration` | `—` | 14 |
| POST | `/api/workspaces/:workspaceId/integrations/:integrationId/sync` | `postIntegrationSync` | `—` | 15 |
| GET | `/api/workspaces/:workspaceId/projects/:projectId/integration-events` | `getProjectIntegrationEventList` | `—` | 16 |

Also declared directly in `server/src/app.ts` are `GET /health`, `GET /health/live`, `GET /health/ready`, and `GET /api/ping`. The inventory contains 104 route declarations plus these four application endpoints.

## Appendix D — Dependency versions

Versions below are declared ranges, not a report of installed versions. Security-specific packages are omitted under the scope stated above.

### client

**dependencies**

- `@reduxjs/toolkit` `^2.13.0`
- `@tailwindcss/vite` `^4.3.3`
- `@tanstack/react-query` `^5.104.1`
- `lucide-react` `^1.25.0`
- `react` `^19.2.7`
- `react-dom` `^19.2.7`
- `react-redux` `^9.3.0`
- `react-router-dom` `^7.18.1`
- `socket.io-client` `^4.8.4`
- `tailwindcss` `^4.3.3`

**devDependencies**

- `@eslint/js` `^10.0.1`
- `@playwright/test` `^1.65.1`
- `@types/node` `^24.13.2`
- `@types/react` `^19.2.17`
- `@types/react-dom` `^19.2.3`
- `@vitejs/plugin-react` `^6.0.2`
- `eslint` `^10.5.0`
- `eslint-plugin-react-hooks` `^7.1.1`
- `eslint-plugin-react-refresh` `^0.5.3`
- `globals` `^17.6.0`
- `typescript` `~6.0.2`
- `typescript-eslint` `^8.61.0`
- `vite` `^8.1.0`
- `vitest` `^5.0.3`

### server

**dependencies**

- `@babel/parser` `7.29.7`
- `@prisma/adapter-pg` `^7.10.0`
- `@prisma/client` `^7.10.0`
- `@socket.io/redis-adapter` `^8.3.0`
- `bullmq` `^6.4.2`
- `cors` `^2.8.6`
- `dotenv` `^17.4.2`
- `es-module-lexer` `^3.0.5`
- `esbuild` `0.28.2`
- `express` `^5.2.1`
- `ioredis` `^6.0.0`
- `nodemailer` `^10.2.1`
- `pg` `^8.23.0`
- `socket.io` `^4.8.4`
- `tar` `^8.1.10`
- `zod` `^4.4.3`

**devDependencies**

- `@types/cors` `^2.8.19`
- `@types/express` `^5.0.6`
- `@types/node` `^26.1.2`
- `@types/pg` `^8.23.1`
- `@types/supertest` `^7.2.1`
- `prisma` `^7.10.0`
- `supertest` `^7.3.1`
- `tsx` `^4.23.4`
- `typescript` `^7.0.2`
- `vitest` `^5.0.3`

## Appendix E — Review coverage

The tree in Appendix A is a path inventory. The following files were read in full or in focused excerpts to support the report. Reading an excerpt is not a full audit of the file.

- `client/package.json`
- `server/package.json`
- `client/src/main.tsx`
- `client/src/App.tsx`
- `client/src/components/layout/Shell.tsx`
- `client/src/components/layout/SideBar.tsx`
- `client/src/pages/HomePage.tsx`
- `client/src/pages/GithubRepositoriesPage.tsx`
- `client/src/pages/CodebaseGuidePage.tsx`
- `client/src/pages/GithubTasksPage.tsx`
- `client/src/pages/RepoAtlasPage.tsx`
- `client/src/api/repoAtlas.ts`
- `client/src/components/repo-atlas/RepoAtlasDiagram.tsx`
- `client/src/components/repo-atlas/connection-priority.ts`
- `client/src/components/repo-atlas/ContextExportPanel.tsx`
- `client/vite.config.ts`
- `server/src/index.ts`
- `server/src/app.ts`
- `server/src/db/prisma.ts`
- `server/src/services/task.service.ts`
- `server/src/repositories/task.repository.ts`
- `server/src/services/project.service.ts`
- `server/src/controllers/task.controller.ts`
- `server/src/controllers/project.controller.ts`
- `server/src/schemas/task.schema.ts`
- `server/src/schemas/project.schema.ts`
- `server/src/schemas/workspace.schema.ts`
- `server/src/services/repo-atlas.service.ts`
- `server/src/workers/repo-atlas.worker.ts`
- `server/src/lib/repo-atlas/analyzer.ts`
- `server/src/lib/repo-atlas/types.ts`
- `server/src/lib/repo-atlas/enhance.ts`
- `server/src/lib/repo-atlas/diagram.ts`
- `server/src/services/github-issue-discovery.service.ts`
- `server/src/services/github-issue-matcher.service.ts`
- `server/src/services/analytics.service.ts`
- `server/src/services/knowledge.service.ts`
- `server/src/services/agent.service.ts`
- `server/src/realtime/server.ts`
- `server/prisma/schema.prisma`
- `server/prisma.config.ts`
- `Dockerfile.render`
- `server/scripts/run-web-and-workers.mjs`
- `.github/workflows/ci.yml`
- `docs/testing.md`
- `docs/render-deployment.md`
- `render.yaml`
- `docker-compose.yml`

Route files in Appendix C were read for declarations. Additional source files, tests, migrations, lockfiles, generated code, and documentation were indexed or inspected selectively. Generated client internals and dependency lockfile contents were not individually reviewed. Security-specific internals and credentials were deliberately excluded. Local ignored files, live service state, browser behavior, and test results were not inspected.
