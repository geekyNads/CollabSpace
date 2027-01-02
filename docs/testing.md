# Testing GitCollab

The repository has server unit and PostgreSQL integration tests, client unit tests, and Playwright browser specs. GitHub Actions runs server unit and integration tests, the server build, client tests, lint and build, and a Render image build on pull requests and pushes to `main` and `develop`. Playwright is not run in CI.

## Safety requirements

- Never point `DATABASE_URL_TEST` at production, a shared database, or a non-loopback host.
- Database-backed tests accept only a local PostgreSQL database named `gitcollab_it_20261226_gemini_01` and verify both PostgreSQL and client addresses are loopback.
- Keep GitHub tokens, webhook secrets, OAuth credentials, and production data out of the repository and test output.
- Use a dedicated GitHub test repository and test accounts for any live integration checks.

## Prerequisites

Install Node.js 22 and npm, install dependencies in `server` and `client`, and run a local PostgreSQL instance that accepts TCP connections on loopback. Create a disposable database named `gitcollab_it_20261226_gemini_01` and a local database role with permission to create and clear test data.

## Server unit tests

From the `server` directory:

```powershell
npm ci
npx prisma generate
npm run test:unit
```

Unit tests do not use the integration database. They cover deterministic graph analysis, GitHub parsing and OAuth/webhook validation, and other isolated service logic.

## Server integration tests

Set both database variables to the exact disposable database on the local machine. Substitute your local role and password; URL-encode reserved characters in the password.

```powershell
cd server
$env:DATABASE_URL_TEST = "postgresql://<local-user>:<local-password>@127.0.0.1:5432/gitcollab_it_20261226_gemini_01"
$env:DATABASE_URL = $env:DATABASE_URL_TEST
npx prisma migrate deploy
npm run test:integration
```

The integration setup rejects a different database name, a remote host, or a non-loopback PostgreSQL/client address. A container with a published port (`-p 5433:5432`) is rejected, because PostgreSQL does not see the connection as loopback; CI runs its container with `--network host` on Linux. It clears test rows before each test, so use this database only for this suite. Do not run it against your development database.

The security tests check that GitHub, RepoAtlas and AI routes answer a request for another workspace's resource exactly as they answer one for a resource that does not exist, and that Socket.IO connections cannot join or receive events from a workspace the user does not belong to. See [tenant isolation](../server/docs/tenant-isolation.md).

**Known limitation:** the Socket.IO tests replace Redis presence with a stand-in, so storing and expiring presence in Redis is not covered.

## Client tests, lint, and build

From the `client` directory:

```powershell
npm ci
npm test
npm run lint
npm run build
```

## Playwright browser specs

The Playwright specs are not run by CI and currently include an older email/password sign-in journey. The current app routes `/login` back to the public home and uses GitHub OAuth, so those specs need updating before they can serve as verification of the current sign-in flow. Do not provide production credentials to the browser suite. The `E2E_BASE_URL`, `E2E_MAINTAINER_EMAIL`, `E2E_MAINTAINER_PASSWORD`, and `E2E_REPO_ATLAS_REPOSITORY_ID` variables used in the specs are for a dedicated local test deployment and test account only.

## Manual public-flow checklist

Use a local or staging deployment with no production user data:

1. Open `/` and enter a public repository such as `facebook/react`.
2. Refresh the repository route directly and confirm the page still loads.
3. Open a public issue route and confirm issue context appears. Copy Context (Markdown) should announce success, separate snapshot file candidates from summaries, and offer selectable text if clipboard access is denied. Without a snapshot it should not invent files. The isolated browser spec `e2e/public-issue-context.spec.ts` uses a mocked public API and clipboard to test these states.
4. Generate an architecture map and confirm it identifies the analyzed commit.
5. Open `/issues` and `/profile`; confirm the GitHub sign-in path is available while signed out.
6. With a dedicated test GitHub OAuth App, sign in and verify personalized issue/profile requests.
7. If webhooks are configured, redeliver a test event and confirm the delivery is deduplicated.

The manual flow does not replace automated tests. For the deployment topology and remaining checks, see [deployment and verification](DEPLOYMENT_AND_VERIFICATION.md).
