# Contributing to CollabSpace

Thanks for considering a contribution. This guide explains how to find work, run the app locally, and submit a change that is straightforward to review.

## Find a piece of work

- Browse the open issues and choose one with a clear scope. Issues marked “good first issue” or “help wanted” are good starting points.
- Before doing implementation work, comment on the issue to request it. Wait until a maintainer assigns the issue to you; an open issue or an unassigned pull request does not reserve the work.
- You may have at most two open issues assigned to you at a time. Finish or ask a maintainer to unassign one before requesting a third.
- If no issue covers the work, open an issue describing the user problem and proposed behavior, then wait for assignment before starting. Small typo and documentation fixes follow the same assignment rule.
- Check the current code and issue acceptance criteria before starting; a roadmap item may describe planned work rather than an existing feature.

## Set up the project

You need Git, Node.js with npm, and PostgreSQL. Redis is used for background jobs and some realtime/cache features; the local Compose file can start Redis when your contribution needs it.

Clone the repository:

~~~bash
git clone https://github.com/piyusshhjangid/CollabSpace.git
cd CollabSpace
~~~

Set up the server in one terminal:

~~~bash
cd server
npm ci
~~~

Copy server/.env.example to server/.env. On PowerShell, run:

~~~powershell
Copy-Item .env.example .env
~~~

Set DATABASE_URL to your local PostgreSQL database and set JWT_SECRET to a long, random local value. Never commit server/.env or paste secrets into an issue or pull request. Apply migrations, then start the API:

~~~bash
npx prisma migrate deploy
npm run dev
~~~

Set up the client in a second terminal:

~~~bash
cd client
npm ci
npm run dev
~~~

The current client routes are declared in `client/src/App.tsx`. The main public pages are `/`, `/architecture`, `/context`, `/:owner/:repo`, `/:owner/:repo/tree/:branch`, and `/:owner/:repo/issues/:number`. `/issues` and `/profile` are personalized pages. Older paths are compatibility redirects: `/tasks` goes to `/issues`; `/repositories`, `/codebase`, `/pull-requests`, `/contributors`, and `/activity` go to `/`; `/workspaces`, `/projects`, `/execution`, `/delivery-health`, and `/insights` also go to `/`. The route table is the source of truth when URLs change.

For work involving Redis or the notification worker, start Redis from the repository root with docker compose up -d redis. The worker also needs SMTP settings; see server/.env.example.

The Render container starts only the API after applying migrations. To run the API and the GitHub, recovery, integration, and RepoAtlas workers together for local/demo use, configure Redis and run `npm run start:demo` from `server`. The supervisor and individual worker scripts are listed in `server/package.json`. New RepoAtlas generation jobs advance through API requests; the RepoAtlas worker is for legacy Redis jobs.

## Make and verify a change

- Create a focused branch from upstream `develop`. Use a prefix such as `feat/`, `fix/`, `docs/`, or `test/`.
- Keep each pull request limited to one assigned issue. Include the issue number in the pull request description.
- Do not open a pull request until the related issue is assigned to you. Keep no more than two open assigned issues at once.
- Preserve workspace isolation and permission checks on every server-side resource path. Do not trust a workspace or user ID supplied by the client as authorization.
- If a change affects API input, database structure, or user-visible behavior, update the relevant validation, migration, documentation, and UI together.
- Run the checks relevant to your change before opening a pull request:

~~~bash
cd server
npm test
npx tsc --noEmit
~~~

~~~bash
cd client
npm test
npm run lint
npm run build
~~~

If a check cannot run because a local service or credential is unavailable, say which check was skipped and why. Do not include secrets, real user data, or production credentials in test output.

## Open a pull request

- Open contributor pull requests against `develop`; do not target `main`. Maintainers promote reviewed changes from `develop` to `main` through the release process.
- Explain the user problem and the change.
- Link the issue assigned to you with “Closes #123” when the pull request completes it.
- Include relevant test results and screenshots for user-interface changes.
- Call out database migrations, configuration changes, security impact, and follow-up work.
- Keep the pull request focused and update it in response to review.

By submitting a contribution, you agree that it will be distributed under the repository's MIT license. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
