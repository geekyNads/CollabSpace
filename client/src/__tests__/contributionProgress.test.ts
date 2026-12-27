import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { ContributionProgress } from "../api/githubDiscovery";
import { ContributionProgressView } from "../components/github/ContributionProgressPanel";

const issue: ContributionProgress["items"][number] = {
  id: "1", number: 7, title: "Fix the header", htmlUrl: "https://github.com/acme/app/issues/7",
  repository: "acme/app", stage: "ASSIGNED", countsTowardLimit: true, pullRequest: null,
};
const render = (progress: Partial<ContributionProgress>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ContributionProgressView, {
    progress: { githubLogin: "dev", assignedCount: 0, limit: 2, nextStep: "REQUEST_ISSUE", items: [], ...progress },
  }))).replace(/<!-- -->/g, "");

describe("contribution progress panel", () => {
  it("invites a contributor with no assignments to request an issue", () => {
    const html = render({});
    expect(html).toContain("0 of 2");
    expect(html).toContain("Request an issue");
    expect(html).toContain('href="/issues"');
  });

  it("tells a contributor at the limit to finish an issue first", () => {
    const html = render({ assignedCount: 2, nextStep: "LIMIT_REACHED", items: [issue, { ...issue, id: "2" }] });
    expect(html).toContain("2 of 2");
    expect(html).toContain("Finish an issue before requesting another");
    expect(html).not.toContain("Browse issues");
  });

  it("shows the linked pull request and the requested changes", () => {
    const html = render({
      assignedCount: 1, nextStep: "ADDRESS_REVIEW",
      items: [{ ...issue, stage: "CHANGES_REQUESTED", pullRequest: { number: 9, htmlUrl: "https://github.com/acme/app/pull/9" } }],
    });
    expect(html).toContain("Respond to the requested changes");
    expect(html).toContain("Changes requested");
    expect(html).toContain("PR #9");
  });

  it("does not show a count when there is nothing to track", () => {
    expect(render({ githubLogin: null, nextStep: "CONNECT_GITHUB" })).not.toContain("0 of 2");
    expect(render({ nextStep: "NO_REPOSITORIES" })).not.toContain("0 of 2");
  });
});
