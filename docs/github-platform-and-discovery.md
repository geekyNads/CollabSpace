# GitHub-Native Contribution Platform & Issue Discovery

CollabSpace integrates directly with GitHub for repository-centric open-source collaboration, contributor onboarding, real-time webhook synchronization, and personalized issue discovery.

---

## 1. GitHub OAuth & Credential Security

Implemented in `server/src/services/github-oauth.service.ts` and `server/src/routes/auth.routes.ts`:

- Supports both **Sign in with GitHub** (`LOGIN`) and **Link GitHub Account** (`LINK`).
- Requested scopes: `read:user user:email public_repo`.
- CSRF protection via single-use, SHA-256 hashed, 10-minute expiring `github_oauth_states` records.
- GitHub OAuth access tokens are encrypted at rest with AES-256 (`encryptIntegrationCredentials` using `INTEGRATION_ENCRYPTION_KEY`) and are never returned to the frontend.

---

## 2. Repository-Isolated Contributor Access

Maintainers connect specific GitHub repositories to a workspace without exposing their entire GitHub account or unrelated repositories to contributors.

- **Connecting & Syncing:** Owners/Admins with `CONNECT_GITHUB_REPOSITORY` connect an accessible repository (`POST /api/workspaces/:workspaceId/github/repositories`) and trigger full syncs (`POST .../sync`) of issues, comments, pull requests, and contributors.
- **Contributor Invite Codes:** Maintainers generate single- or multi-use invite codes (`CS-...`) stored only as SHA-256 hashes in `github_repository_invite_codes` with configurable expiry, max-use limits, and revocation.
- **Joining a Repository:** A contributor redeems a code via `POST /api/github/join`. Inside a single Prisma transaction, CollabSpace claims the code use count, adds workspace membership (`MEMBER` if absent), and creates a `github_repository_members` record (`CONTRIBUTOR`).
- **Strict Isolation:** Repository endpoints check `github_repository_members` directly (`accessibleRepository`). A workspace member who has not joined a repository receives empty lists and `404` on direct repository lookups (`server/tests/github-platform-access.test.ts`).
- **Claim Approval Workflow:** Contributors request assignment on open issues (`POST .../issues/:issueId/claims`); maintainers approve or reject requests (`POST .../issues/:issueId/claims/:claimId/decision`). Self-approval by contributors is rejected.
- **PR-to-Issue Linking:** Pull request titles and bodies are parsed (`githubClosingIssueNumbers`) to link closing references (`Fixes #123`, `Closes #123`) automatically.

---

## 3. Webhook Ingestion & Reliability

Implemented in `server/src/routes/github.routes.ts`, `server/src/workers/github-events.worker.ts`, and `server/src/services/github-webhook-sync.service.ts`:

- `POST /integrations/github` runs before `express.json()` so `X-Hub-Signature-256` can be verified against raw request bytes using constant-time comparison (`server/src/lib/github-webhook-security.ts`).
- Deliveries are deduplicated by `X-GitHub-Delivery` ID (`github_webhook_deliveries`) and queued via BullMQ (`github-events` queue) before asynchronous normalization.
- Event timestamps protect against out-of-order deliveries overwriting newer issue/PR state.
- Relevant in-app notifications (`github_notifications`) are created privately for linked recipients.

---

## 4. Personalized GitHub Issue Discovery

Implemented across `server/src/routes/github-discovery.routes.ts`, `server/src/services/github-issue-discovery.service.ts`, `server/src/services/github-issue-matcher.service.ts`, `server/src/services/github-contributor-profile.service.ts`, `server/src/services/github-issue-detail.service.ts`, `server/src/services/github-saved-issues.service.ts`, and `client/src/pages/GithubTasksPage.tsx`.

### Navigation Tabs

1. **For You** — Personalized GitHub search blended with contributor profile technologies, topics, and difficulty.
2. **Explore** — Open-source search across GitHub with filters for language, label, difficulty, assignment, and sort.
3. **Unassigned** — Open issues with no assignees.
4. **My Repositories** — Issues across repositories owned by the user on GitHub.
5. **Contributing** — Issues in repositories the user has joined in CollabSpace or previously interacted with.
6. **Assigned to Me** — Open issues currently assigned to the user's GitHub handle.
7. **Saved** — Bookmarked issues persisted in `github_saved_issues`.
8. **Workspace Tasks** *(UI tab)* — Preserves synced workspace repository tasks with claim/resolve controls.

### Program Tags

- An issue belongs to GSoC or SWoC only when it has the exact `gsoc` or `swoc` label. Case does not matter. Text in the title or body, and similar labels such as `gsoc-ideas`, never tag an issue.
- The `program` query parameter accepts `all`, `gsoc`, `swoc`, or `untagged` and combines with the other filters. Every returned issue includes a `programs` array.
- To support another program, add its label to `server/src/lib/issue-programs.ts` and to the client filter options.

### Project Plan Matching

- A contributor can describe a project plan on the Issues page: goals, required technologies, expected difficulty, and labels. It is stored per account in the browser's local storage and is never sent to the server.
- `client/src/lib/projectPlan.ts` scores each returned issue against the filled-in parts of the plan and lists the reasons on the issue card.
- With **Best Match**, the issues on each page are ordered by plan score. Other sorts keep their order and still show the reasons. Without a plan, or with matching turned off, discovery is unchanged.

### Scoring Engine & Contributor Profile

- `github_user_contributor_profiles` stores inferred and user-editable technologies, topics, preferred difficulty (`BEGINNER`, `INTERMEDIATE`, `ADVANCED`), and learning goals (auto-inferred from `/user/repos` when GitHub is connected).
- `scoreAndRankIssues` evaluates candidate issues deterministically across:
  - Tech stack match against known languages/frameworks
  - Alignment with user learning goals
  - Estimated difficulty (`BEGINNER` / `INTERMEDIATE` / `ADVANCED` from label signals) vs target tier
  - Unassigned availability bonus
  - Recency bonus
- Every returned issue includes `matchScore`, `recommendationCategory`, `whyItMatches` explanation, `repositoryRelationship`, and `isUnassigned`.
- Users can bookmark issues (`github_saved_issues`), hide/dismiss issues (`github_issue_feedback`), and open a slide-over **Issue Detail Drawer** fetching live GitHub comments, CollabSpace membership status (a connected repository is reported only to its own members), and grounded contribution-preparation steps (`suggestedFirstSteps`, `technicalRequirements`, `questionsToClarify`, `potentialAreas`).

---

## 5. Relevant Database Tables

- `github_accounts`, `github_oauth_states`
- `github_repositories`, `github_repository_members`, `github_repository_invite_codes`
- `github_issues`, `github_issue_comments`, `github_issue_claims`
- `github_pull_requests`, `github_pull_request_reviews`
- `github_contributors`, `github_repository_contributors`
- `github_activity_events`, `github_notifications`, `github_webhook_deliveries`
- `github_user_contributor_profiles`, `github_saved_issues`, `github_issue_feedback`
