# GitCollab (formerly CollabSpace) — Product Transformation Audit

> **Historical planning snapshot.** This audit records the pre-transformation state and proposed work; statements below about mandatory login, protected public routes, and legacy navigation are not descriptions of the current implementation. For current route behavior, use [Product Architecture](NEW_PRODUCT_ARCHITECTURE.md), [Repository Architecture](repository-architecture.md), and the source code.

## 1. Existing Architecture

The repository is a TypeScript modular monolith with two independent npm packages:
- **`client/`**: React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + React Router 7 + TanStack Query 5 + Redux Toolkit 2 (`client/src/main.tsx`, `client/src/App.tsx`).
- **`server/`**: Node.js + Express 5 (`"type": "module"`) + Prisma 7 (`@prisma/adapter-pg`) + PostgreSQL + Redis/BullMQ + Socket.IO (`server/src/index.ts`, `server/src/app.ts`).

Public/private repository architecture mapping already exists in `server/src/lib/repo-atlas/` (`analyzer.ts`, `archive.ts`, `classification.ts`, `diagram.ts`, `enhance.ts`, `relationship-labels.ts`, `http-relationships.ts`) backed by `repo_atlas_snapshots`, `repo_atlas_jobs`, and `server/src/workers/repo-atlas.worker.ts`.

## 2. Actual Current User Journeys

1. **Mandatory Login & Workspace Gate (`client/src/App.tsx:48-83`, `client/src/components/layout/Shell.tsx:212-228`):**
   - Every route except `/login`, `/signup`, and `/onboarding` is wrapped in `<ProtectedRoute><Shell>...</Shell></ProtectedRoute>`.
   - Unauthenticated visitors hitting `/` or `/repositories/public/:owner/:name/architecture` are redirected to `/login`.
   - Authenticated users with 0 workspaces are redirected by `Shell.tsx:227` to `/onboarding` (`OnboardingPage.tsx`).
2. **Public RepoAtlas (`server/src/routes/repo-atlas.routes.ts:12-13`):**
   - `GET /api/github/public/:owner/:name/architecture` and `POST /api/github/public/:owner/:name/architecture/generate` are both gated by `requireAuth`.
   - `requestPublicArchitecture` (`server/src/services/repo-atlas.service.ts:47`) and `createPublicJobUnderLimit` (`server/src/repositories/repo-atlas.repository.ts:40`) require a non-null `userId` for advisory locking and rate limiting.
3. **Personalized Issue Discovery & Profile (`server/src/routes/github-discovery.routes.ts:18`):**
   - `GET /api/github/discovery/issues`, `GET/PUT/POST /api/github/discovery/profile`, and `GET /api/github/discovery/issues/:owner/:repo/:number` are implemented and backed by `github_user_contributor_profiles` and `github_saved_issues`.

## 3. Complete Route Inventory (Before Transformation)

| Route | Component | Auth / Workspace Gate | Status |
| --- | --- | --- | --- |
| `/login` | `LoginPage.tsx` | `GuestRoute` | Legacy email/password + GitHub OAuth |
| `/signup` | `SignUpPage.tsx` | `GuestRoute` | Legacy email/password signup |
| `/onboarding` | `OnboardingPage.tsx` | `OnboardingRoute` | Workspace creation/invite gate |
| `/` | `HomePage.tsx` | `ProtectedRoute` + `Shell` | Workspace GitHub overview |
| `/repositories` | `GithubRepositoriesPage.tsx` | `ProtectedRoute` + `Shell` | Workspace-scoped repo connect |
| `/codebase` | `CodebaseGuidePage.tsx` | `ProtectedRoute` + `Shell` | Workspace repo guide |
| `/repositories/:repositoryId/architecture` | `RepoAtlasPage.tsx` | `ProtectedRoute` + `Shell` | Connected RepoAtlas |
| `/repositories/public/:owner/:name/architecture` | `RepoAtlasPage.tsx` | `ProtectedRoute` + `Shell` | Public RepoAtlas (incorrectly gated) |
| `/tasks`, `/tasks/:taskId` | `GithubTasksPage.tsx`, `GithubTaskDetailPage.tsx` | `ProtectedRoute` + `Shell` | Issue Discovery + Workspace Tasks |
| `/pull-requests`, `/contributors`, `/activity` | GitHub platform pages | `ProtectedRoute` + `Shell` | Workspace GitHub views |
| `/workspaces`, `/projects`, `/execution`, `/delivery-health`, `/insights` | `<Navigate>` redirects | — | Legacy delivery redirects |

## 4. Backend API Inventory

| Router (`server/src/app.ts`) | Endpoints | Auth / Workspace | Classification |
| --- | --- | --- | --- |
| `repo-atlas.routes.ts` | `/api/github/public/:owner/:name/architecture*`, `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture*` | `requireAuth` on public routes (must remove); `workspaceContext` on connected | **ADAPT** (open public routes + add public issue context) |
| `github-discovery.routes.ts` | `/api/github/discovery/*` | `requireAuth` (no `workspaceContext`!) | **KEEP / ADAPT** (powers Issues & Profile) |
| `auth.routes.ts` | `/auth/github/start`, `/auth/github/callback`, `/auth/github/account`, `/auth/refresh`, `/auth/logout`, `/auth/login`, `/auth/register` | Public / `requireAuth` | **KEEP** (GitHub OAuth + session refresh) |
| `github-platform.routes.ts` | `/api/workspaces/:workspaceId/github/*` | `requireAuth` + `workspaceContext` | **INTERNAL / KEEP** (preserve backward compat) |
| `github.routes.ts` | `/integrations/github` webhook + workspace integrations | HMAC / `workspaceContext` | **INTERNAL** |
| `workspace`, `project`, `task`, `execution`, `graph`, `delivery-health`, `ai`, `analytics`, `scenario`, `recovery`, `agent`, `knowledge`, `integration`, `invitation` | `/api/workspaces/*`, `/api/projects/*` | `requireAuth` + `workspaceContext` | **INTERNAL** (deprecate in UI, retain in DB/API) |

## 5. Feature Dependency Map & Classification

| Feature | Classification | Notes |
| --- | --- | --- |
| Public Architecture (`repo-atlas/*`, `repo-atlas.worker.ts`) | **ADAPT** | Remove `requireAuth` from public endpoints; support anonymous `userId: null` with IP + global rate limits |
| Context & Issue Context (`ContextExportPanel`, `context-export.ts`, `github-issue-detail.service.ts`) | **ADAPT** | Add unauthenticated public issue context endpoint `GET /api/github/public/:owner/:name/issues/:number` grounded in `latestPublicSnapshot` |
| GitHub OAuth (`github-oauth.service.ts`, `githubOAuth.ts`) | **KEEP** | CSRF state, AES-256-GCM token encryption, popup `postMessage` origin check |
| Personalized Issues (`github-issue-discovery.service.ts`, `github-issue-matcher.service.ts`) | **ADAPT** | Expose under `/issues` (OAuth-gated, no workspace required) |
| Developer Profile (`github-contributor-profile.service.ts`, `ContributorProfileModal.tsx`) | **ADAPT** | Expose under `/profile` (OAuth-gated, no workspace required) |
| Workspace-first UI (`OnboardingPage`, `WorkspaceManagementPage`, `Shell` workspace gate) | **REMOVE (from active UX)** | Remove mandatory workspace/onboarding gate from public & OAuth flows; keep internal DB tables |
| Legacy Delivery / Project / Task / Knowledge / Integrations | **INTERNAL** | Retain Prisma models, migrations, and server modules to avoid breaking tests or data |

## 6. Database Dependency Assessment

- `repo_atlas_snapshots` and `repo_atlas_jobs` already have nullable `repository_id`, `workspace_id`, and `requested_by` (`server/prisma/schema.prisma`), meaning **zero database schema migrations are required** to support anonymous public Architecture snapshots and jobs.
- `github_user_contributor_profiles` and `github_saved_issues` are keyed by `user_id` (not `workspace_id`).
- `users.github_user_id` (`BigInt?`) stores the stable GitHub account ID.

## 7. Exact Implementation Gaps Identified

1. **Public RepoAtlas auth gate:** `repo-atlas.routes.ts:12-13` enforces `requireAuth` on `/github/public/:owner/:name/architecture*`, and `createPublicJobUnderLimit` assumes a non-null `userId`.
2. **No public issue context API:** `github-discovery.routes.ts` requires `requireAuth` for `/github/discovery/issues/:owner/:repo/:number` and does not return Architecture-matched files/modules from the public snapshot.
3. **Client `Shell` blocks unauthenticated visitors:** `App.tsx` wraps almost everything in `ProtectedRoute` + `Shell` (which redirects to `/login` or `/onboarding`).
4. **Routing lacks `/:owner/:repo`:** Only `/repositories/public/:owner/:name/architecture` exists; `/:owner/:repo`, `/:owner/:repo/tree/:branch`, and `/:owner/:repo/issues/:number` are missing.
5. **Branding & Navigation:** Current UI uses `CollabSpace`, `RepoAtlas`, and `Tasks` across `Logo.tsx`, `TopBar.tsx`, `RepoAtlasPage.tsx`, `HomePage.tsx`, and `GithubTasksPage.tsx` instead of **GitCollab** with **Architecture**, **Context**, **Issues**, and **Profile**.

## 8. Proposed Target Architecture & File Plan

- **Backend:**
  - `server/src/routes/repo-atlas.routes.ts`: Remove `requireAuth` from public architecture routes; add `optionalAuth` + `rateLimit` on generate; add `GET /github/public/:owner/:name/issues/:number` (and optional `?branch=` support).
  - `server/src/controllers/repo-atlas.controller.ts` & `server/src/services/repo-atlas.service.ts` & `server/src/repositories/repo-atlas.repository.ts`: Allow `userId: string | null` in `requestPublicArchitecture` and `createPublicJobUnderLimit` (using `rateLimitKey` for advisory lock and IP/user + global limits); add `getPublicIssueContext(owner, name, issueNumber)` using public GitHub REST API (+ optional `GITHUB_FALLBACK_TOKEN`) and `latestPublicSnapshot` module/file matching.
- **Frontend:**
  - `client/src/types/navigation.ts`, `client/src/components/Logo.tsx`, `client/src/components/layout/TopBar.tsx`, `client/src/components/layout/PublicShell.tsx`: **GitCollab** branding (`Understand code. Find opportunities. Contribute better.`) and 4-item navigation (`Architecture`, `Context`, `Issues`, `Profile`) without workspace/onboarding gates.
  - `client/src/pages/HomePage.tsx`: Public GitCollab homepage with prominent repo URL / `owner/repo` input, example repos (`facebook/react`, `vercel/next.js`, `microsoft/vscode`), Architecture overview, Issues CTA, and Connect GitHub CTA.
  - `client/src/pages/RepoAtlasPage.tsx`: Public Architecture + Context view (`/:owner/:repo`, `/:owner/:repo/tree/:branch`, and `/repositories/public/:owner/:name/architecture` compatibility), using GitCollab **Architecture** / **Context** terminology.
  - `client/src/pages/PublicIssueContextPage.tsx`: Public issue context page (`/:owner/:repo/issues/:number`) showing GitHub issue metadata, original link, and evidence-backed relevant modules/files from Architecture.
  - `client/src/pages/IssuesPage.tsx` (wrapping/adapting `GithubTasksPage.tsx` discovery) & `client/src/pages/ProfilePage.tsx`: OAuth-gated **Issues** and **Profile** pages with clean GitHub OAuth connect gate when unauthenticated.
  - `client/src/pages/ConnectGithubPage.tsx`: Dedicated `/connect/github` OAuth flow.
  - `client/src/App.tsx`: Reserved-route-safe `/:owner/:repo` routing + compatibility routes.

## 9. Risk, Test, & Rollback Plan

- **Risks:** Route collisions between `/:owner/:repo` and app routes (mitigated by explicit reserved segment list + GitHub slug validation); anonymous abuse of public analysis (mitigated by Express `rateLimit` + DB hourly limit + global limit + public-only check in worker).
- **Test Plan:** Server Vitest unit tests for public RepoAtlas anonymous access, rate limits, private-repo rejection, and public issue context; Client Vitest tests for route resolution, repo input normalization, navigation, and Context export; Client lint & production build.
- **Rollback Plan:** All changes live on `feat/gitcollab-transformation` branched from `origin/develop`; `main` and existing DB tables/migrations remain untouched.
