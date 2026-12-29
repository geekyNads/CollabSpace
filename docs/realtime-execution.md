# Live execution graph

This guide covers workspace Socket.IO behavior retained in the backend. It is not a claim that every described workspace screen is part of GitCollab's current navigation.

## Trust boundary

Socket.IO shares the HTTP server. The handshake accepts the existing short-lived JWT through Socket.IO's `auth` payload and verifies the signature and expiry. A socket begins with no workspace subscription. `workspace:join` accepts only a workspace id, then checks the authenticated user against `workspace_members` before joining the server-owned `workspace:<id>` room. The client cannot choose a raw room name or publish execution events.

## Event contract

Task create/update, dependency create/delete, completed GitHub repository syncs, and processed GitHub webhooks increment a PostgreSQL workspace sequence and emit only `{ sequence, resource, action, id }` as `execution:event`. GitHub changes use the `repository` resource with the CollabSpace repository id. The payload contains no task title or private workspace data. REST and PostgreSQL remain authoritative; socket messages are cache invalidation hints.

## Ordering and recovery

The counter is advanced atomically with `upsert + increment`, so concurrent writes receive distinct monotonically increasing sequence values. The graph endpoint returns the current workspace sequence with a fresh snapshot. The browser subscribes again after every reconnect and refetches the graph; each change also invalidates the graph query. This intentionally uses a snapshot to heal missed messages rather than relying on Socket.IO as an event store.

The client tracks a visible live/reconnecting state. If the socket is unavailable, the graph remains usable through normal HTTP reads and mutations. Realtime is an enhancement and never replaces API validation or server authorization.

## GitHub pages

The app shell keeps one subscription for the current workspace (`client/src/lib/realtime.ts`). Any event marks that workspace's cached GitHub activity, tasks, overview, pull requests, contributors, and repositories as out of date, and React Query refetches the ones on screen. Bursts are grouped into one refresh, and a reconnect triggers a refresh to cover missed events. GitHub-wide issue discovery is not refreshed because it uses the GitHub search quota.

### Operator requirements

- **Webhook-driven updates need Redis on both sides.** Webhooks are processed by a separate worker (`npm run worker:github`), which publishes through the Redis adapter. Set the same `REDIS_URL` for the API and the worker, or those events never reach browsers. The API logs `Socket.IO Redis adapter enabled.` when it is connected.
- **Without Redis**, a manual repository sync still updates browsers connected to the same API instance. Webhook changes do not appear live.
- **GitHub-wide issue discovery is never live.** Only data stored for a connected repository is refreshed.

## Operational boundary

Socket.IO uses the Redis adapter when `REDIS_URL` is configured and reachable, allowing events to reach clients connected to different API instances. If Redis is unavailable, the API falls back to single-instance delivery. Workspace event sequences remain in PostgreSQL; Redis presence is ephemeral.
