import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import { AuthContext, type AuthContextValue } from "../context/authContextDef";
import IssuesPage from "../pages/IssuesPage";
import ProfilePage from "../pages/ProfilePage";

const auth: AuthContextValue = {
  user: null, isAuthenticated: false, isInitializing: false,
  loginWithGithub: () => Promise.reject(new Error("not used")),
  connectGithub: () => Promise.resolve(),
  logout: () => Promise.resolve(),
};
const render = (page: ReturnType<typeof createElement>, value: Partial<AuthContextValue> = {}) =>
  renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(AuthContext.Provider, { value: { ...auth, ...value } }, page))));

describe("signed-out pages", () => {
  it.each<[string, ComponentType, string, string]>([
    ["Issues", IssuesPage, "Connect GitHub to discover issues", "Keep a shortlist"],
    ["Profile", ProfilePage, "Connect GitHub for your profile", "Set your preferences"],
  ])("shows the shared sign-in layout with its own copy on %s", (_name, page, title, highlight) => {
    const html = render(createElement(page));
    expect(html).toContain("gc-oauth-layout");
    expect(html).toContain("Continue with GitHub");
    expect(html).toContain(title);
    expect(html).toContain(highlight);
    expect(html).toContain('href="/architecture"');
    expect(html).toContain('href="/context"');
  });

  it("keeps the copy distinct between the two pages", () => {
    expect(render(createElement(IssuesPage))).not.toContain("Set your preferences");
    expect(render(createElement(ProfilePage))).not.toContain("Keep a shortlist");
  });

  it.each([
    ["signed in", { isAuthenticated: true }, true],
    ["checking the session", { isInitializing: true }, false],
  ])("hides the sign-in layout while %s", (_name, value, showsContent) => {
    const html = render(createElement(GithubOAuthGate, { title: "Sign in", description: "", highlights: [], children: "Private content" }), value);
    expect(html).not.toContain("gc-oauth-layout");
    expect(html.includes("Private content")).toBe(showsContent);
  });
});
