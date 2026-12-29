# Delivery Intelligence

This is a backend design and API guide for retained workspace delivery features. These capabilities are not all exposed in GitCollab's current navigation.

CollabSpace keeps declared task status separate from observed delivery signals. PostgreSQL is the source of truth for tasks, integration events, evidence and reconciliation output. External evidence is append-only; the reconciled truth record is derived and can be recomputed.

## GitHub evidence ingestion

1. A workspace owner or admin connects a repository from **Repositories**.
2. Configure a GitHub webhook to `POST /integrations/github` with JSON content type and the same value as `GITHUB_WEBHOOK_SECRET`.
3. Subscribe to `push`, `pull_request`, `pull_request_review`, `check_run`, `workflow_run`, `issues`, `issue_comment` and `deployment_status`.
4. Run `npm run worker:github` from `server` with PostgreSQL and Redis available.

The API verifies `X-Hub-Signature-256` against the unmodified request bytes with a constant-time comparison, stores each `X-GitHub-Delivery` once, and acknowledges after queueing. The worker normalizes repository tasks, pull requests, reviews, comments and activity into the GitHub-native workspace. Raw webhook payloads are cleared from PostgreSQL after successful processing.

Delayed and out-of-order deliveries keep the source event timestamp. Reconciliation recomputes truth from the recent evidence set using source confidence and age decay rather than applying events as a state-transition sequence. Competing signals can therefore produce `CONFLICT`; teams should use the timestamped timeline to review them.

`GITHUB_WEBHOOK_SECRET` is configured once per API deployment; repository secrets are not saved in CollabSpace. For separate secret rotation per repository or GitHub App installation-token operations, deploy an integration gateway with encrypted per-installation credentials before adopting that model.

## Truth and evidence

Evidence records include source, event, capture time, observed signal, confidence, explanation and provenance. They are immutable through the API. Reconciliation weights evidence by source and age, explains competing signals, and writes a derived `task_truth` row. A workspace-wide pass runs every 15 minutes in the GitHub worker; an authenticated workspace member can also request reconciliation.

The weights are deterministic product heuristics, not statistical guarantees. A merged pull request alone does not assert a production deployment. The UI displays disagreement between the current task status and external observations.

## Forecast and drift

`GET /api/workspaces/:workspaceId/projects/:projectId/health` (backed by `server/src/services/delivery-health.service.ts` and `server/src/lib/delivery-health.ts`) separates **measured project facts** from **heuristic forecast estimates** and makes evidence quality, assumptions, and confidence explicit.

### Evidence sources and measurements

The `measurements` (`kind: "MEASURED_FACTS"`) object reports only directly recorded project data as of `referenceDate`:

- **Tasks (`tasks`)**: counts of total, completed, open, blocked, overdue (`due_date < referenceDate`), stale (`updated_at < referenceDate - 14d`), predecessor-waiting tasks, and open tasks with a saved execution-plan duration.
- **Completions (`task_status_history`)**: distinct project tasks transitioning to `DONE` within the 28-day window `[referenceDate - 28d, referenceDate]`. When no completions exist in that window, `observedVelocityTasksPerWeek` is `null` rather than reporting a fallback guess as a measurement.
- **Dependency graph (`task_dependencies`)**: edge count and whether the graph is a valid DAG (`graphValid`, `cyclicTaskIds`).
- **Baseline plan (`execution_plans` / `execution_plan_tasks`)**: latest saved plan end date for the project's linked outcome, if any.
- **External evidence and truth (`task_evidence` / `task_truth`)**: observation count up to `referenceDate` (future-dated observations beyond `referenceDate` are excluded and counted separately), reconciled truth coverage (`null` when no tasks exist), average truth confidence (`null` when no `task_truth` rows exist), latest capture timestamp and age, stale evidence counts, and conflict counts.

### Estimates, assumptions, and reproducibility

The `forecast` (`kind: "FORECAST_ESTIMATE"`), `drift` (`kind: "FORECAST_ESTIMATE"`), and `health` (`kind: "HEURISTIC_ESTIMATE"`) sections contain derived planning estimates and always record the contributing `forecast.evidence`, applied `forecast.assumptions`, and `limitations`:

- **Velocity and fallback**: uses observed 28-day weekly throughput when completions exist (`velocitySource: "OBSERVED_28D_COMPLETIONS"`). When completion history is empty, it falls back to `max(0.25, completedTasks / 4)` tasks per week, marks `forecast.status` as `"LOW_CONFIDENCE"`, and emits `LOW_FORECAST_SAMPLE`.
- **Durations and critical path**: remaining duration uses critical-path scheduling over open tasks and saved `execution_plan_tasks` durations, falling back to `3` business days per task when no plan duration is saved, or to the sum of open task durations if the dependency graph contains a cycle (`INVALID_DEPENDENCY_GRAPH`).
- **Simulation**: when open tasks exist, 500 deterministic seeded simulations (xorshift32 seeded from project ID, sorted open task IDs, completion sample count, and velocity) produce `p50` and `p85` business-day offsets and UTC dates from `referenceDate`, with simulated schedule delay bounded by up to 12 business days of risk exposure (`BLOCKED`, `OVERDUE`, `DEPENDENCY_WAIT`, `STALE`).
- **Determinism**: identical inputs and the same `referenceDate` (passable via service options or optional `?referenceDate=<ISO-8601>` query parameter) always produce identical outputs regardless of database row order or host timezone.

### Missing, stale, and conflicting evidence

`evidenceQuality` keeps data-quality conditions distinct from the forecast dates themselves:

- **Missing evidence**: projects with no tasks return `forecast.status = "UNAVAILABLE"` with `null` dates/velocities and `NO_PROJECT_TASKS`. Projects without `task_evidence` or verified `task_truth` receive `evidenceQuality.status = "MISSING"` and `MISSING_EXTERNAL_EVIDENCE`.
- **Stale evidence**: open tasks and external evidence older than `14` days relative to `referenceDate` are classified as `STALE` (or `MIXED` when some tasks have fresh evidence and others only have stale evidence) and emit `STALE_EVIDENCE`.
- **Conflicting evidence**: reconciled `task_truth.observed_status = "CONFLICT"`, declared-vs-observed status mismatches, and tasks with competing raw `task_evidence` signals (e.g., `AT_RISK` alongside `IN_PROGRESS`/`PARTIALLY_COMPLETE`/`COMPLETE`) are preserved in `evidenceQuality.conflicts` without picking a winner and emit `CONFLICTING_EVIDENCE`.

### Confidence, limitations, and calibration

`forecast.confidence` (`"UNAVAILABLE" | "LOW" | "MEDIUM" | "HIGH"`) and `confidenceDetails.score` (`0..1`) start from completion sample count (`>= 8` -> `HIGH`, `>= 3` -> `MEDIUM`, `< 3` -> `LOW`) and are capped downward when evidence does not support that tier:

- Cyclic dependency graph or conflicting evidence: capped at `LOW`.
- Missing external evidence, stale/mixed external evidence, or all open tasks lacking saved durations: capped at `MEDIUM`.

**Calibration and limitations:** The forecast simulations, risk exposure weights, `health.score` penalty formula, and `confidenceDetails.score` are **deterministic product heuristics and are not empirically calibrated** against historical project outcomes. Velocity does not adjust for task complexity, assignee capacity, partial availability, or holidays, and `task_status_history` completion counts treat every `DONE` transition equally. Empirical calibration is future work that would compare historical point-in-time forecasts (replayed via `referenceDate`) against actual delivery dates once enough completed project timelines are recorded.

## Grounded analysis and approvals

AI analysis receives bounded, structured task, evidence, forecast and health data. User and integration text is treated as untrusted data. The model has no direct tools and cannot change the system's deterministic state. Output must satisfy a response schema; only existing project evidence IDs are kept as citations. Requests are rate limited, time bounded and audited. `GEMINI_API_KEY` is optional; without it, analysis returns a configuration error while non-AI features continue to work.

Task recommendations can be saved as proposals. A workspace member must explicitly approve or reject each proposal. Approval uses the caller's authenticated identity and task-creation permission, atomically records the decision and task, then invalidates the summary cache and publishes a realtime event. There is no model-side approval bypass.

## Operations

- `GET /health/live` reports process liveness.
- `GET /health/ready` checks PostgreSQL and returns `503` when the database is unavailable.
- Redis is optional for existing summary/auth fallbacks, but durable webhook processing and cross-instance fanout require Redis.
- The CI workflow builds and lints the client and compiles the server. It does not provision databases, credentials, or a public hosting account.
