# Tenant isolation and security tests

Workspace authorization is enforced in the server. A signed-in identity comes from the verified access token; workspace membership and resource scope are checked on each protected route. A workspace ID supplied by a caller selects context but does not grant access.

## Authorization boundaries

For workspace-scoped operations, the server must:

1. Authenticate the caller and derive the user ID from the verified session.
2. Resolve workspace membership and role on the server.
3. Validate the requested resource belongs to that workspace and, where relevant, the requested project.
4. Apply the route's permission and business rules before reading or changing data.

Connected GitHub repository routes add repository membership checks. Workspace membership alone does not grant access to a connected repository. Public GitHub repository routes have separate route-level rules and must not be treated as private-repository access.

## Test coverage

The database-backed suite includes the security, token, audit, workspace, and task tests under `tests/security` and `tests/`. It exercises cross-workspace reads and writes, role checks, invalid identifiers, refresh-token replay, and rejected operations that must leave data unchanged. The suite is part of `npm run test:integration`.

The test bootstrap is `tests/setup.ts`. It refuses to run unless `DATABASE_URL_TEST` points to PostgreSQL database `gitcollab_it_20261226_gemini_01` over loopback, and it verifies the PostgreSQL and client addresses before clearing test rows. Never point it at a development, shared, or production database.

## GitHub, RepoAtlas, AI and realtime coverage

| Test file in `tests/security/` | Covers |
| --- | --- |
| `github-isolation.test.ts` | Every workspace-scoped GitHub and RepoAtlas route, maintainer and admin boundaries, and mixed parent and child IDs |
| `discovery-isolation.test.ts` | Discovery, saved issues, notifications, contributor codes and public RepoAtlas maps |
| `discovery-detail-isolation.test.ts` | The repository connection shown in public issue detail |
| `ai-isolation.test.ts` | AI analysis, proposals, decisions and cited evidence |
| `realtime-isolation.test.ts` | Socket.IO sign-in, workspace joins, heartbeats, leaves and event delivery |

For workspace-scoped GitHub, RepoAtlas and AI routes, each cross-tenant request is sent twice: once with a real ID from the other tenant and once with a random ID. Both must return the same status and body, so a response cannot reveal that the resource exists. A rejected request must also change none of the recorded rows and make no call to GitHub or the AI provider. Every route has a matching request that succeeds, so a wrong URL cannot pass as a rejection.

When you add a route to one of these routers, add it to the route table in the matching test file.

The realtime tests replace Redis presence with a stand-in, so storing and expiring presence in Redis is not covered. None of these tests needs Redis or network access.

## Run safely

Create a disposable local database named `gitcollab_it_20261226_gemini_01`, then run these commands from `server`. Replace the placeholders with credentials for that local database only; URL-encode reserved characters in the password.

```powershell
$env:DATABASE_URL_TEST = "postgresql://<local-user>:<local-password>@127.0.0.1:5432/gitcollab_it_20261226_gemini_01"
$env:DATABASE_URL = $env:DATABASE_URL_TEST
npx prisma generate
npx prisma migrate deploy
npm run test:integration
```

Do not use `prisma db push` for this test setup. The migrations in `server/prisma/migrations` are the schema source of truth. For complete prerequisites and the current CI behavior, see [the testing guide](../../docs/testing.md).
