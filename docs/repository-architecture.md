# RepoAtlas: repository architecture maps

RepoAtlas creates a commit-pinned architecture map for a GitHub repository. It resolves local JavaScript and TypeScript references, highlights important relationships, and links each file to the analyzed commit. Nearby related files can appear in lightly colored sections. The map is separate from the task execution graph.

## System flow

1. An authenticated user requests a map for a repository they are a member of, or requests a public repository map.
2. The API checks repository membership for connected repositories and persists a job record.
3. The API stores a PostgreSQL-backed job. The frontend advances it through bounded processing requests; no background worker or Redis queue is required for new Architecture jobs.
4. Each request atomically claims one job step, then calls only `api.github.com`, resolves the branch to a commit SHA, downloads a bounded source archive, and runs deterministic analysis. Network calls run outside database transactions.
5. When configured and consented, the API asks the shared Gemini service to summarize the verified graph. Gemini may refine only the overview and existing module descriptions. Unknown module ids or invalid JSON fall back to the deterministic graph.
6. The graph snapshot and job state are persisted in PostgreSQL. Repeated analysis at the same commit reuses the cached snapshot only when it is AI-enhanced and its schema version matches; static snapshots do not block a later AI enhancement attempt.

## Static analysis and bounds

The analyzer excludes generated, vendored, build and binary paths, indexes up to 250 files and limits individual file bodies to 40 KB. Repository archives are limited to 25 MB compressed and 8 MB expanded. JavaScript and TypeScript references are resolved against the fetched files. Source usage supplies labels such as “routes to”, “requests data” and “reads from” where it can be inferred. Explicit local HTTP requests can also be matched to unambiguous mounted Express routes. These links include the request method, route pattern and source line. Unclear relationships retain their import labels.

### Connection labels and line styles

Labels come from what the source file does with the imported name, for example “renders”, “uses hook”, “validates with”, “enqueues” or “publishes events”. A value that is only read is labelled “uses”. “imports” remains for side-effect imports, unused names and names that a local variable may shadow.

Each connection also has a kind, which sets its line style:

| Kind | Line | Meaning |
| --- | --- | --- |
| `direct` | Solid | The source file uses or re-exports a runtime value, or runs the module for its side effects. |
| `indirect` | Dashed | An HTTP request matched to a local route, with no import between the files. |
| `async` | Dashed | A dynamic `import()`, a queued job, or a published or subscribed event. |
| `type-only` | Dashed | Only types are used, so nothing is loaded at runtime. |

When two files are connected in more than one way, the strongest kind is shown, in the order of the table. The diagram footer explains the line styles. The kind is also written next to the label in the file details, the selected connection and the Connections list, so it does not depend on seeing the dashes. The Mermaid export draws dashed kinds as `-.->`.

The overview keeps its file selection when connection filtering changes. Both Overview and Mapped files emphasize useful relationships, with All links available for lower-level references. Mapped files keeps related files together across pages when possible. File details can open connected files on other pages. Selecting a line opens its source evidence. Other listed source languages are indexed by path, without language-specific reference parsing.

Source links include the exact analyzed commit. Snapshots made before schema version 7 have no connection kinds, so their lines are all solid. Regenerate them to obtain the current labels and line styles. The graph is deterministic and usable without an AI provider.

The Codebase Guide links repositories to overview, task, pull-request, contributor, activity and architecture views. Connected issue detail can persist selected module/file links in PostgreSQL. Context export retrieves explicitly selected connected-repository files at the analyzed commit; limits are 30 files, 32 KB per file, and 512 KB total. Secret-like paths, generated/dependency folders and non-text extensions are blocked. Private export requires a connected GitHub token and `INTEGRATION_ENCRYPTION_KEY`.

## Optional Gemini summary

Set the shared server-side `GEMINI_API_KEY` and `GEMINI_MODEL` to enable enhancement. The API sends compact node/edge data, up to 1 KB of README text and up to two 500-character manifest excerpts. It does not upload source files. Private connected repositories require an explicit per-request consent choice. Response JSON is schema-validated, module IDs are checked against the static graph, and the model cannot add paths, nodes or edges. Invalid output and provider failures are surfaced with an explicitly labeled static fallback; it is never represented as AI-enhanced.

## Data and cache

`repo_atlas_jobs` stores processing mode, idempotency key, stage, commit SHA, lease owner/token/expiry, attempts, next retry time, checkpoint, errors and resulting snapshot id. Claims use short PostgreSQL transactions with `FOR UPDATE SKIP LOCKED`; GitHub and Gemini requests happen after the transaction ends. Expired leases are recovered on later requests. `repo_atlas_snapshots` stores graph JSON, warnings, analysis mode, repository identity and commit SHA. Connected snapshots are scoped to a CollabSpace workspace and repository, with deletion cascades. Public snapshots are separate from connected/private repository records. A connected repository and commit pair is upserted; public snapshot reads select the latest matching owner/repository. Partial unique database indexes prevent more than one active job per connected repository or public repository.

The public routes cache what they read from GitHub: the default branch for 5 minutes (architecture), and the repository and issue details for 1 minute (issues). A change on GitHub can take that long to show. The cache is in Redis when configured, with an in-memory fallback of at most 200 entries per API process, and a newly created public Architecture job drops the cached default branch. Private repositories are never cached.

## API

Connected-repository endpoints require a signed-in user, workspace context, and repository membership. Public endpoints are intentionally unauthenticated and only accept public repositories.

| Method | Route | Access |
| --- | --- | --- |
| `GET` | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture` | Workspace context and repository membership |
| `POST` | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/generate` | Workspace context and repository membership |
| `POST` | `/api/workspaces/:workspaceId/github/architecture/jobs/:jobId/process` | Workspace context and membership in the job repository; advances one bounded step |
| `GET` | `/api/workspaces/:workspaceId/github/architecture/jobs/:jobId` | Workspace context and membership in the job repository |
| `GET` | `/api/github/public/:owner/:name/architecture` | Public access; only public repository snapshots are returned |
| `POST` | `/api/github/public/:owner/:name/architecture/generate` | Public access with per-IP and per-user limits |
| `POST` | `/api/github/public/architecture/jobs/:jobId/process` | Public access with a per-IP limit; advances one bounded step |
| `GET` | `/api/github/public/:owner/:name/architecture` | Public; only public repository snapshots are returned |
| `POST` | `/api/github/public/:owner/:name/architecture/generate` | Public; rate limited to 10 requests per hour |
| `POST` | `/api/github/public/architecture/jobs/:jobId/process` | Public access with a per-IP limit; advances one bounded step |

The public issue-context endpoint is `GET /api/github/public/:owner/:name/issues/:issueNumber`. It is rate limited separately. These public endpoints do not grant access to connected private repositories.

Public jobs make unauthenticated GitHub API calls unless an authenticated requester has a linked GitHub credential. The API explicitly rejects private repositories on the public endpoint. Repository names are validated and all remote requests use a fixed `https://api.github.com` origin.

## Authorization and privacy

Connected repository reads, generation requests and job status checks require a matching repository membership in the requested workspace. A GitHub community invite does not grant GitHub access. Public endpoints cannot be used to fetch private repository content. OAuth tokens are decrypted through the existing token service, never included in job payloads or logs, and are sent only to GitHub's API host.

## Jobs, webhooks and failures

New jobs use PostgreSQL and do not require Redis or a background worker. Each HTTP processing request runs one bounded step. Lease tokens prevent stale owners from saving results, retries are persisted with bounded exponential backoff, and a snapshot is saved in the same transaction that marks the job complete. The frontend polls with increasing delays and stops after five minutes with a resume option. Push webhooks can persist a refresh job, which advances when a member next opens Architecture. Existing jobs marked `LEGACY_REDIS` are preserved and still require the legacy worker to drain; they are not silently converted or deleted. Other application queues, including GitHub events and integration sync, remain separate and still need their existing worker/Redis infrastructure.

## Configuration and commands

Architecture generation requires `DATABASE_URL` and no worker process. `REDIS_URL` is optional: besides the API's shared request limits, Architecture uses Redis only for the public GitHub cache. Project analysis and Architecture share `GEMINI_API_KEY` and `GEMINI_MODEL`; knowledge embeddings use the same API key and the separate `GEMINI_EMBEDDING_MODEL` selector. There is no DeepSeek configuration or fallback. Without Redis, process-local rate limits and single-instance realtime delivery apply; other queued features need their separate workers.

```powershell
# Apply the versioned schema migration and generate Prisma types
cd server
npx prisma migrate deploy
npx prisma generate

# Local/demo supervisor for unrelated existing worker-backed features
npm run start:demo
```

For a zero-cost Architecture deployment, run only the API with its PostgreSQL database. The API applies the additive migration before starting when launched with `npm run db:migrate:deploy && npm run start`. The Docker Compose RepoAtlas worker remains only to support legacy Redis jobs; new PostgreSQL jobs are advanced by API requests. GitHub event and integration workers remain separate requirements for their unrelated queued features.

## Testing

`server/tests/unit/repo-atlas.test.ts` covers filtering, framework recognition, local import resolution, aliases, cycles, grounded paths, connection labels and kinds, Gemini routing, response validation, and deterministic fallback. `server/tests/unit/gemini.test.ts` covers shared credentials, embedding calls, quota exhaustion, transient retries, timeouts, and malformed responses. The three fixture directories under `server/tests/fixtures/repo-atlas/` contain sample files and expected module/edge/exclusion outputs. `server/tests/repo-atlas.test.ts` covers member access boundaries and public cached-snapshot reads. Playwright coverage and its current sign-in limitation are documented in [the testing guide](testing.md).

Run the unit and API tests against the local isolated test database:

```powershell
cd server
npm run test:unit -- --run tests/unit/repo-atlas.test.ts
npm run test:integration -- --run tests/repo-atlas.test.ts
npm run build
```

## Known limitations

- Static import edges are currently resolved for JavaScript and TypeScript only. Other listed languages are grouped by structure and language, without language-specific import parsing.
- CommonJS `require()` calls are linked and labelled “requires” when the path is written in full, for example `require("./service")`. Computed paths such as `require("./" + name)` are skipped because the target cannot be known without running the code. `require.resolve()`, `module.require()` and files that declare their own `require` (bundles and AMD wrappers) are also skipped. A `require` created with `createRequire()` is supported.
- Framework detection is based on recognized package manifest dependencies and is intentionally conservative.
- The overview displays a bounded selection of files and key links. Source-usage labels and connection kinds are static inferences and cannot establish runtime behavior. SVG/PNG export and a mobile bottom-sheet detail panel are not implemented.
- Issue suggestions use deterministic path/module text matching. They are explicitly suggestions, not a verified change-impact analysis.
- Suggestions on public repositories that are not connected to a CollabSpace workspace remain browser-local because no CollabSpace task record exists for shared links.
- API integration tests do not yet exercise live worker generation, private-repository denial from the public endpoint, rate-limit exhaustion, or concurrent queue deduplication. The Playwright test covers the UI against a mocked API response, not a live GitHub worker.
