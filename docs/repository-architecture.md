# RepoAtlas: repository architecture maps

RepoAtlas creates a commit-pinned architecture map for a GitHub repository. It resolves local JavaScript and TypeScript references, highlights important relationships, and links each file to the analyzed commit. Nearby related files can appear in lightly colored sections. The map is separate from the task execution graph.

## System flow

1. An authenticated user requests a map for a repository they are a member of, or requests a public repository map.
2. The API checks repository membership for connected repositories and persists a job record.
3. BullMQ sends the job to `repo-atlas-worker`.
4. The worker calls only `api.github.com`, reads repository metadata, resolves the default branch to a commit SHA, downloads a bounded source archive, then runs deterministic analysis.
5. When configured, the worker asks DeepSeek V4.1 Flash to summarize the verified graph. DeepSeek may refine only the overview and existing module descriptions. Unknown module ids or invalid JSON fall back to the deterministic graph.
6. The graph snapshot and job state are persisted in PostgreSQL. Repeated analysis at the same commit reuses the cached snapshot when its schema version matches.

## Static analysis and bounds

The analyzer excludes generated, vendored, build and binary paths, indexes up to 1,200 files and limits individual file bodies to 80 KB. JavaScript and TypeScript references are resolved against the fetched files. Source usage supplies labels such as “routes to”, “requests data” and “reads from” where it can be inferred. Explicit local HTTP requests can also be matched to unambiguous mounted Express routes. These links include the request method, route pattern and source line. Unclear relationships retain their import labels.

The overview keeps its file selection when connection filtering changes. Both Overview and Mapped files emphasize useful relationships, with All links available for lower-level references. Mapped files keeps related files together across pages when possible. File details can open connected files on other pages. Selecting a line opens its source evidence. Other listed source languages are indexed by path, without language-specific reference parsing.

Source links include the exact analyzed commit. Regenerate older snapshots to obtain the current labels. The graph is deterministic and usable without an AI provider.

The Codebase Guide links repositories to overview, task, pull-request, contributor, activity and architecture views. Connected issue detail can persist selected module/file links in PostgreSQL. Context export retrieves explicitly selected connected-repository files at the analyzed commit; limits are 30 files, 32 KB per file, and 512 KB total. Secret-like paths, generated/dependency folders and non-text extensions are blocked. Private export requires a connected GitHub token and `INTEGRATION_ENCRYPTION_KEY`.

## Optional DeepSeek summary

Set `ARCHITECTURE_AI_API_KEY` on the server to enable enhancement. Architecture uses DeepSeek V4.1 Flash through `https://api.deepseek.com/chat/completions` with model ID `deepseek-flash`. The worker sends compact node/edge data, bounded manifest excerpts and at most 6 KB of README text. It does not upload source files. Response JSON is schema-validated, module IDs are checked against the static graph, and the model cannot add paths, nodes or edges. Invalid model output keeps the static result and adds a warning. Provider/network errors fail the job so the existing queue retries it; exhausted jobs can be retried from the UI. There is no Gemini fallback. DeepSeek API usage is billed according to its current pricing.

## Data and cache

`repo_atlas_jobs` stores queue state, actual processing stage, commit SHA, errors and the resulting snapshot id. `repo_atlas_snapshots` stores graph JSON, warnings, analysis mode, repository identity and commit SHA. Connected snapshots are scoped to a CollabSpace workspace and repository, with deletion cascades. Public snapshots are separate from connected/private repository records. A connected repository and commit pair is upserted; public snapshot reads select the latest matching owner/repository. Partial unique database indexes prevent more than one active job per connected repository or public repository.

## API

All endpoints require a CollabSpace login:

| Method | Route | Access |
| --- | --- | --- |
| `GET` | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture` | Workspace context and repository membership |
| `POST` | `/api/workspaces/:workspaceId/github/repositories/:repositoryId/architecture/generate` | Workspace context and repository membership |
| `GET` | `/api/workspaces/:workspaceId/github/architecture/jobs/:jobId` | Workspace context and membership in the job repository |
| `GET` | `/api/github/public/:owner/:name/architecture` | Authenticated user; only public repository snapshots are returned |
| `POST` | `/api/github/public/:owner/:name/architecture/generate` | Authenticated user; five new public jobs per user per hour |

Public repository jobs can use the caller's linked GitHub OAuth credential. If none is available, the worker makes unauthenticated public API calls. The worker explicitly rejects private repositories on the public endpoint. Repository names are validated and all remote requests use a fixed `https://api.github.com` origin.

## Authorization and privacy

Connected repository reads, generation requests and job status checks require a matching repository membership in the requested workspace. A GitHub community invite does not grant GitHub access. Public endpoints cannot be used to fetch private repository content. OAuth tokens are decrypted through the existing token service, never included in job payloads or logs, and are sent only to GitHub's API host.

## Jobs, webhooks and failures

Redis is required for RepoAtlas generation. Jobs retry transient failures up to three times with exponential delay. Push webhooks schedule a refresh for connected repositories, while active jobs are deduplicated. The progress state is persisted as `QUEUED`, `FETCHING_REPOSITORY`, `ANALYZING_FILES`, and `READY`; failed jobs include a bounded error code/message and can be retried from the UI. If Redis is missing, the API reports that the worker queue is unavailable rather than running analysis in the request handler.

## Configuration and commands

`REDIS_URL` is required for generation. `ARCHITECTURE_AI_PROVIDER` defaults to `deepseek`, `ARCHITECTURE_AI_MODEL` defaults to `deepseek-flash`, and `ARCHITECTURE_AI_API_KEY` is the server-only DeepSeek secret. Keep `GEMINI_API_KEY` and `GEMINI_MODEL` for the separate AI analysis feature; neither is used by Architecture.

```powershell
# Apply the versioned schema migration and generate Prisma types
cd server
npx prisma migrate deploy
npx prisma generate

# Run the background worker in a separate terminal
npm run worker:repo-atlas

# The production demo command starts the API and registered workers together
npm run start:demo
```

The app Docker Compose profile includes `repo-atlas-worker`. Render's `start:demo` process also starts it; its existing `REDIS_URL` service must be available.

## Testing

`server/tests/unit/repo-atlas.test.ts` covers filtering, framework recognition, local import resolution, aliases, cycles, grounded paths, DeepSeek model routing, response validation, and the deterministic fallback. The three fixture directories under `server/tests/fixtures/repo-atlas/` contain sample files and expected module/edge/exclusion outputs. `server/tests/repo-atlas.test.ts` covers member access boundaries and public cached-snapshot reads. The Playwright journey mocks the generated diagram and requires login credentials plus `E2E_REPO_ATLAS_REPOSITORY_ID`.

Run the unit and API tests against the local isolated test database:

```powershell
cd server
npm run test:unit -- --run tests/unit/repo-atlas.test.ts
npm run test:integration -- --run tests/repo-atlas.test.ts
npm run build
```

## Known limitations

- Static import edges are currently resolved for JavaScript and TypeScript only. Other listed languages are grouped by structure and language, without language-specific import parsing.
- Framework detection is based on recognized package manifest dependencies and is intentionally conservative.
- The overview displays a bounded selection of files and key links. Source-usage labels are static inferences and cannot establish runtime behavior. SVG/PNG export and a mobile bottom-sheet detail panel are not implemented.
- Issue suggestions use deterministic path/module text matching. They are explicitly suggestions, not a verified change-impact analysis.
- Suggestions on public repositories that are not connected to a CollabSpace workspace remain browser-local because no CollabSpace task record exists for shared links.
- API integration tests do not yet exercise live worker generation, private-repository denial from the public endpoint, rate-limit exhaustion, or concurrent queue deduplication. The Playwright test covers the UI against a mocked API response, not a live GitHub worker.
