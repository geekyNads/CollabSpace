import { expect, test } from "@playwright/test";
import type { PublicIssueContextResponse } from "../src/api/repoAtlas";

const fixture: PublicIssueContextResponse = {
  repository: { owner: "demo", name: "project", fullName: "demo/project", htmlUrl: "https://github.com/demo/project",
    description: null, language: "TypeScript", defaultBranch: "main" },
  issue: { number: 12, title: "Fix search", body: "Search fails for this synthetic fixture.", state: "open",
    htmlUrl: "https://github.com/demo/project/issues/12", labels: [{ name: "bug", color: null }],
    author: null, commentsCount: 0, createdAt: "2026-12-29", updatedAt: "2026-12-29" },
  architecture: { hasSnapshot: true, commitSha: "abc1234", overview: "Example snapshot",
    suggestedModules: [{ moduleId: "m1", label: "Search", description: "Check the query handling",
      matchedTerms: ["search"], relevantFiles: ["src/search.ts"], score: 1 }] },
};
const route = "**/api/github/public/demo/project/issues/12";

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (request) => {
    const url = new URL(request.request().url());
    return url.origin === new URL(baseURL!).origin ? request.continue() : request.abort();
  });
  await page.route((url) => url.pathname.startsWith("/api/"), (request) => request.fulfill({ status: 404, json: { message: "Unexpected test request" } }));
  await page.route((url) => url.pathname.startsWith("/auth/"), (request) => request.fulfill({ status: 401, json: { message: "Not signed in" } }));
});

test("copies API-provided Markdown with accessible success and mobile layout", async ({ page }, testInfo) => {
  await page.route(route, (request) => request.fulfill({ json: fixture }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => { document.body.dataset.copied = text; } },
    });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/demo/project/issues/12");
  const copy = page.getByRole("button", { name: "Copy Context (Markdown)" });
  await expect(copy).toBeVisible();
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Issue context copied to clipboard.");
  const markdown = await page.locator("body").getAttribute("data-copied");
  expect(markdown).toContain("https://github.com/demo/project/issues/12");
  expect(markdown).toContain("src/search.ts");
  expect(markdown).toContain("Snapshot summaries (may be AI-generated)");
  expect(markdown).not.toContain("src/index.ts");
  await expect(page.getByRole("textbox", { name: "Issue context Markdown" })).toHaveCount(0);
  expect(await copy.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(375);
  await testInfo.attach("mobile-copy-success", { body: await page.screenshot(), contentType: "image/png" });
});

test("reports clipboard denial and provides a selectable fallback, then retries", async ({ page }) => {
  await page.route(route, (request) => request.fulfill({ json: {
    ...fixture, architecture: { hasSnapshot: false, commitSha: null, overview: null, suggestedModules: [] },
  } }));
  await page.addInitScript(() => {
    let attempts = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => {
        if (attempts++ === 0) throw new DOMException("Denied", "NotAllowedError");
      } },
    });
  });
  await page.goto("/demo/project/issues/12");
  const copy = page.getByRole("button", { name: "Copy Context (Markdown)" });
  await copy.click();
  await expect(page.getByRole("status")).toContainText("Clipboard access failed");
  const textarea = page.getByRole("textbox", { name: "Issue context Markdown" });
  await expect(textarea).toHaveValue(/No Architecture snapshot available/);
  await expect(textarea).toHaveAttribute("readonly", "");
  await textarea.focus();
  expect(await textarea.evaluate((element: HTMLTextAreaElement) => element.selectionEnd - element.selectionStart)).toBe((await textarea.inputValue()).length);
  await copy.click();
  await expect(page.getByRole("status")).toHaveText("Issue context copied to clipboard.");
  await expect(textarea).toHaveCount(0);
});

test("presents a light-themed retry after request failure and recovers", async ({ page }, testInfo) => {
  let available = false;
  await page.route(route, (request) => available
    ? request.fulfill({ json: fixture })
    : request.fulfill({ status: 503, json: { message: "Synthetic outage" } }));
  await page.goto("/demo/project/issues/12");
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(retry).toHaveClass(/gc-button-light/);
  await expect(page.getByRole("button", { name: "Copy Context (Markdown)" })).toHaveCount(0);
  await testInfo.attach("retry-state", { body: await page.screenshot(), contentType: "image/png" });
  available = true;
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copy Context (Markdown)" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
