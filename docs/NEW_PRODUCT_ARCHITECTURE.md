# GitCollab — Product Architecture

**GitCollab** (*Understand code. Find opportunities. Contribute better.*) provides two independent experiences on a shared TypeScript/React/Express/PostgreSQL/Redis architecture:

## 1. Public Architecture & Context (No Auth Required)

- **Routes:**
  - `/` (`HomePage.tsx`): Repository search (`owner/repository` or GitHub URL) + example repositories.
  - `/:owner/:repo` and `/:owner/:repo/tree/:branch` (`RepoAtlasPage.tsx`): Public Architecture visualization, module/file explorer, Mermaid export, and Context text export (`context-export.ts`).
  - `/:owner/:repo/issues/:number` (`PublicIssueContextPage.tsx`): Public issue details + heuristic Architecture module/file matching.
  - `/context` (`ContextPage.tsx`): Direct lookup for `owner/repository#number` or GitHub issue URLs.
  - `/repositories/public/:owner/:name/architecture`: Compatibility route.
- **Backend Endpoints (`server/src/routes/repo-atlas.routes.ts`):**
  - `GET /api/github/public/:owner/:name/architecture`
  - `POST /api/github/public/:owner/:name/architecture/generate` (rate-limited, anonymous-safe)
  - `GET /api/github/public/:owner/:name/issues/:number` (rate-limited, public-repo-only)
- **Worker (`server/src/workers/repo-atlas.worker.ts`):**
  - Downloads public GitHub tarballs in memory (`archive.ts`), runs AST/import analysis (`analyzer.ts`, `relationship-labels.ts`), optionally enhances descriptions (`enhance.ts`), and caches snapshots by `(repository_id, commit_sha)` in `repo_atlas_snapshots`.

## 2. Personalized Issues & Profile (GitHub OAuth Required)

- **Routes:**
  - `/issues` (`IssuesPage.tsx` → `GithubTasksPage.tsx`)
  - `/profile` (`ProfilePage.tsx`)
  - `/connect/github`, `/auth/callback` (`ConnectGithubPage.tsx`)
- **Backend Endpoints (`server/src/routes/github-discovery.routes.ts` & `auth.routes.ts`):**
  - `POST /auth/github/start`, `GET /auth/github/callback`, `GET /auth/github/account`, `DELETE /auth/github/account`
  - `GET /api/github/discovery/issues`, `GET /api/github/discovery/profile`, `PUT /api/github/discovery/profile`, `POST /api/github/discovery/profile/sync`, `GET/POST/DELETE /api/github/discovery/saved*`
