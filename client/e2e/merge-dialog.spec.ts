import { expect, test } from "@playwright/test";

const repository = { id: "repo", full_name: "sample/project", role: "MAINTAINER" };
const item = {
  id: "p1",
  number: 42,
  title: "Update documentation",
  repositories: repository,
  state: "open",
  merge_status: "READY",
  review_status: "NONE",
  head_branch: "docs",
  base_branch: "develop",
  commits_count: 1,
  additions: 3,
  deletions: 1,
  author_login: "alex",
  actor_login: "alex",
  event_type: "push",
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("accessToken", "test-session");
    localStorage.setItem("collabspace_user", JSON.stringify({ id: "u", name: "Alex", email: "alex@example.com" }));
  });
  await page.route("**/api/workspaces", (route) =>
    route.fulfill({ json: { data: [{ id: "w", name: "Demo", role: "OWNER" }] } }),
  );
  await page.route("**/api/workspaces/w/me", (route) => route.fulfill({ json: { data: { role: "OWNER" } } }));
  await page.route("**/github/repositories", (route) => route.fulfill({ json: { repositories: [repository] } }));
});

test.beforeEach(async ({ page }) => {
  await page.route("**/github/pull-requests?*", (route) =>
    route.fulfill({ json: { items: [item], page: 1, limit: 20, total: 1 } }),
  );
});

test("Escape restores focus without merging", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Pull Requests" }).click();
  const trigger = page.getByRole("button", { name: "Merge", exact: true });
  await trigger.click();
  await expect(page.getByLabel("Merge strategy")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

for (const method of ["squash", "merge", "rebase"]) {
  test(`confirms ${method} and handles rejected merges`, async ({ page }) => {
    let attempts = 0;
    await page.route("**/github/pull-requests/p1/merge", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ method });
      if (++attempts === 1) await route.fulfill({ status: 409, json: { message: "Checks required" } });
      else await route.fulfill({ json: { pullRequest: item } });
    });
    await page.goto("/");
    await page.getByRole("navigation").getByRole("link", { name: "Pull Requests" }).click();
    await page.getByRole("button", { name: "Merge", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Merge pull request #42?" });
    const strategy = modal.getByLabel("Merge strategy");
    await expect(strategy).toHaveValue("squash");
    await strategy.selectOption(method);
    const confirm = modal.getByRole("button", { name: "Confirm merge" });
    await confirm.click();
    await expect(modal.getByRole("alert")).toHaveText("Checks required");
    await confirm.click();
    await expect(modal).toBeHidden();
    await expect(page.getByText("Pull request #42 merged on GitHub.")).toBeVisible();
  });
}

test("contributors cannot merge", async ({ page }) => {
  await page.route("**/github/repositories", (route) =>
    route.fulfill({ json: { repositories: [{ ...repository, role: "CONTRIBUTOR" }] } }),
  );
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Pull Requests" }).click();
  await expect(page.getByText(/Update documentation/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Merge", exact: true })).toHaveCount(0);
});
