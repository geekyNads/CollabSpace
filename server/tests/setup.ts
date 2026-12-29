import "dotenv/config";
import { beforeEach, afterAll } from "vitest";
import { isIP } from "node:net";

const integrationDatabaseName = "gitcollab_it_20261226_gemini_01";
const developmentUrl = process.env.DATABASE_URL_TEST;

if (!developmentUrl) {
  throw new Error("DATABASE_URL_TEST is required for database-backed tests; refusing to fall back to DATABASE_URL.");
}

const testUrl = new URL(developmentUrl);
const databaseName = decodeURIComponent(
  testUrl.pathname.replace(/^\/+/, "")
);

if (![
  "localhost", "127.0.0.1", "::1",
].includes(testUrl.hostname) || databaseName !== integrationDatabaseName) {
  throw new Error(
    `Refusing to run tests: DATABASE_URL_TEST must point to local database ${integrationDatabaseName}.`
  );
}

process.env.DATABASE_URL_TEST = testUrl.toString();
process.env.DATABASE_URL = testUrl.toString();
process.env.JWT_SECRET ??= "test-jwt-secret-with-sufficient-length";

const { prisma } = await import("../src/db/prisma.js");

const connectionIdentity = await prisma.$queryRaw<Array<{
  database_name: string;
  server_address: string | null;
  client_address: string | null;
}>>`
  SELECT
    current_database() AS database_name,
    host(inet_server_addr()) AS server_address,
    host(inet_client_addr()) AS client_address
`;
const identity = connectionIdentity[0];
const isLoopbackAddress = (address: string | null | undefined) => {
  if (!address) return false;
  if (isIP(address) === 4) return address.startsWith("127.");
  return isIP(address) === 6 && address.toLowerCase() === "::1";
};

if (
  identity?.database_name !== integrationDatabaseName ||
  !isLoopbackAddress(identity.server_address) ||
  !isLoopbackAddress(identity.client_address)
) {
  await prisma.$disconnect();
  throw new Error(
    `Refusing integration tests: PostgreSQL identity check failed (database=${identity?.database_name ?? "unknown"}, server=${identity?.server_address ?? "unknown"}, client=${identity?.client_address ?? "unknown"}). Expected ${integrationDatabaseName} over TCP loopback.`,
  );
}

beforeEach(async () => {
  await prisma.$transaction([
    prisma.github_notifications.deleteMany(),
    prisma.github_issue_claims.deleteMany(),
    prisma.github_pull_request_reviews.deleteMany(),
    prisma.github_issue_comments.deleteMany(),
    prisma.github_activity_events.deleteMany(),
    prisma.github_pull_requests.deleteMany(),
    prisma.github_issues.deleteMany(),
    prisma.github_repository_contributors.deleteMany(),
    prisma.github_contributors.deleteMany(),
    prisma.github_repository_invite_codes.deleteMany(),
    prisma.repo_atlas_jobs.deleteMany(),
    prisma.repo_atlas_snapshots.deleteMany(),
    prisma.github_repository_members.deleteMany(),
    prisma.github_repositories.deleteMany(),
    prisma.github_app_installations.deleteMany(),
    prisma.github_oauth_states.deleteMany(),
    prisma.github_accounts.deleteMany(),
    prisma.audit_log.deleteMany(),
    prisma.task_status_history.deleteMany(),
    prisma.tasks.deleteMany(),
    prisma.invitations.deleteMany(),
    prisma.refresh_tokens.deleteMany(),
    prisma.workspace_members.deleteMany(),
    prisma.projects.deleteMany(),
    prisma.workspaces.deleteMany(),
    prisma.users.deleteMany(),
  ], { maxWait: 30_000, timeout: 30_000 });
});

afterAll(async () => {
  await prisma.$disconnect();
});

export { prisma };
