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

for (const [path, param, placeholder] of [
  ["activity", "actor", "Filter by contributor"],
  ["pull-requests", "search", "Search pull requests"],
]) {
  test(`${path} debounces filtering, appends pages and resets on search`, async ({ page }) => {
    const requests: string[] = [];
    await page.route(`**/github/${path}?*`, (route) => {
      const params = new URL(route.request().url()).searchParams;
      const number = Number(params.get("page"));
      const term = params.get(param) ?? "";
      requests.push(`${term}:${number}`);
      const items = term === "none" ? [] : [{ ...item, id: String(number), title: `Result ${term} ${number}` }];
      return route.fulfill({ json: { items, page: number, total: items.length ? 2 : 0, limit: 1 } });
    });
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await page
      .getByRole("navigation")
      .getByRole("link", { name: path === "activity" ? "Activity" : "Pull Requests" })
      .click();
    const input = page.getByPlaceholder(placeholder);
    const more = page.getByRole("button", { name: "Load more" });
    await expect(more).toBeVisible();
    requests.length = 0;
    await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
    await input.fill("a");
    await page.clock.runFor(150);
    await input.fill("alex");
    await page.clock.runFor(299);
    expect(requests).toEqual([]);
    await page.clock.runFor(1);
    await page.clock.resume();
    await expect(page.getByText(/Result alex 1/).filter({ visible: true })).toBeVisible();
    await more.click();
    await expect(page.getByText(/Result alex 2/).filter({ visible: true })).toBeVisible();
    await expect(page.getByText(/Result alex 1/).filter({ visible: true })).toBeVisible();
    await expect(more).toBeHidden();
    await input.fill("none");
    await expect(page.getByText(/match(es)? these filters/)).toBeVisible();
    expect(requests).toEqual(["alex:1", "alex:2", "none:1"]);
  });
}
