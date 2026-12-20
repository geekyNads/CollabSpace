import { expect, test } from "@playwright/test";

const email = process.env.E2E_MAINTAINER_EMAIL;
const password = process.env.E2E_MAINTAINER_PASSWORD;
const repoAtlasRepositoryId = process.env.E2E_REPO_ATLAS_REPOSITORY_ID;

test.describe("maintainer repository journey", () => {
  test.skip(!email || !password, "Set E2E_MAINTAINER_EMAIL and E2E_MAINTAINER_PASSWORD for a real test account.");

  test("signs in and reaches the repository-first workflow", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email Address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("link", { name: "Repositories" }).click();
    await expect(page.getByRole("heading", { name: "Repositories" })).toBeVisible();
    await expect(page.getByText("I maintain a repository")).toBeVisible();
    await expect(page.getByText("I am a contributor")).toBeVisible();
  });
});

test.describe("RepoAtlas architecture map", () => {
  test.skip(!email || !password || !repoAtlasRepositoryId, "Set E2E credentials and E2E_REPO_ATLAS_REPOSITORY_ID for the RepoAtlas journey.");

  test("generates a map and opens grounded module details", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email Address").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/$/);

    let generated = false;
    const repositoryId = repoAtlasRepositoryId!;
    await page.route(`**/api/workspaces/**/github/repositories/${repositoryId}/architecture**`, async (route) => {
      if (route.request().method() === "POST") {
        generated = true;
        await route.fulfill({ status: 202, json: { reused: false, job: { id: "e2e-job", status: "QUEUED", stage: "QUEUED", error_message: null } } });
        return;
      }
      await route.fulfill({ json: { repository: { id: repositoryId, fullName: "sample/repo", defaultBranch: "main" }, job: generated ? { id: "e2e-job", status: "COMPLETED", stage: "READY", error_message: null, commit_sha: "abcdef0123456789", created_at: new Date().toISOString() } : null, snapshot: generated ? { id: "e2e-snapshot", owner_login: "sample", repository_name: "repo", commit_sha: "abcdef0123456789", analysis_mode: "STATIC", created_at: new Date().toISOString(), graph: { schemaVersion: 3, diagram: { groups: [{ id: "app", label: "Application components" }], nodes: [{ id: "src/index.ts", title: "Index entry point", path: "src/index.ts", groupId: "app", entryPoint: true }], edges: [], truncated: false }, overview: "Static structure map for 1 code module.", nodes: [{ id: "src", label: "src", kind: "APP", description: "1 TypeScript source file.", filePaths: ["src/index.ts"], language: "TypeScript", framework: null, entryPoint: true, circularDependency: false }], edges: [], externalDependencies: [], warnings: [], stats: { filesAnalyzed: 1, filesSkipped: 0, importCount: 0, truncated: false } } } : null } });
    });

    await page.goto(`/repositories/${repositoryId}/architecture`);
    await expect(page.getByRole("heading", { name: "Map this repository" })).toBeVisible();
    await page.getByRole("button", { name: "Generate map" }).click();
    await expect(page.getByText("Static structure map for 1 code module.")).toBeVisible();
    await expect(page.getByText("Index entry point", { exact: true })).toBeVisible();
    await expect(page.locator('a[href*="/blob/abcdef0123456789/src/index.ts"]')).toBeVisible();
  });
});
