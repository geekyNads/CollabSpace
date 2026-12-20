import "dotenv/config";
import { beforeEach, afterAll } from "vitest";

const developmentUrl = process.env.DATABASE_URL_TEST ?? process.env.DATABASE_URL;

if (!developmentUrl) {
  throw new Error("DATABASE_URL is missing.");
}

const testUrl = new URL(developmentUrl);
const databaseName = decodeURIComponent(
  testUrl.pathname.replace(/^\/+/, "")
);

if (![
  "localhost", "127.0.0.1", "::1",
].includes(testUrl.hostname) || !["collabspace", "collabspace_test", "collabspace_repoatlas_test"].includes(databaseName)) {
  throw new Error(
    "Refusing to run tests: expected a local DATABASE_URL or DATABASE_URL_TEST pointing to an approved CollabSpace test database."
  );
}

if (databaseName === "collabspace") testUrl.pathname = "/collabspace_test";

process.env.DATABASE_URL_TEST = testUrl.toString();
process.env.DATABASE_URL = testUrl.toString();
process.env.JWT_SECRET ??= "test-jwt-secret-with-sufficient-length";

const { prisma } = await import("../src/db/prisma.js");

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
  ]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

export { prisma };
