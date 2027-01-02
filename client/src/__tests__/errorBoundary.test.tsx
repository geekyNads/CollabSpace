// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppLayout from "../components/layout/AppLayout";

vi.mock("../components/layout/TopBar", () => ({
  default: () => (
    <nav>
      <Link to="/broken">Broken page</Link>
      <Link to="/other">Other page</Link>
      <Link to="/also-broken">Also broken page</Link>
    </nav>
  ),
}));

let shouldThrow = true;

function BrokenPage() {
  if (shouldThrow) throw new Error("secret internal detail");
  return <h1>Recovered page</h1>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<h1>Home page</h1>} />
          <Route path="/other" element={<h1>Healthy page</h1>} />
          <Route path="/broken" element={<BrokenPage />} />
          <Route path="/also-broken" element={<BrokenPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  shouldThrow = true;
  // React reports caught render errors through console.error.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AppLayout error boundary", () => {
  it("shows the fallback and keeps the navigation and footer when a page throws", () => {
    renderAt("/broken");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Something went wrong on this page.");
    expect(alert.textContent).not.toContain("secret internal detail");
    expect(screen.getByRole("link", { name: "Other page" })).toBeTruthy();
    expect(screen.getByRole("contentinfo")).toBeTruthy();
  });

  it("renders the page again and focuses the content after Try again", () => {
    renderAt("/broken");
    shouldThrow = false;

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByRole("heading", { name: "Recovered page" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("shows the fallback again when Try again does not help", () => {
    renderAt("/broken");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("goes back to the homepage from the fallback", () => {
    renderAt("/broken");

    fireEvent.click(screen.getByRole("link", { name: "Back to home" }));

    expect(screen.getByRole("heading", { name: "Home page" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the error when moving to a healthy page", () => {
    renderAt("/broken");

    fireEvent.click(screen.getByRole("link", { name: "Other page" }));

    expect(screen.getByRole("heading", { name: "Healthy page" })).toBeTruthy();
  });

  it("keeps the fallback when moving to another page that throws", () => {
    renderAt("/other");

    fireEvent.click(screen.getByRole("link", { name: "Broken page" }));
    expect(screen.getByRole("alert")).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Also broken page" }));
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("AppLayout skip link", () => {
  it("is the first focusable element and moves focus to the main content", () => {
    const { container } = renderAt("/other");
    const skipLink = screen.getByRole("link", { name: "Skip to main content" });

    expect(container.querySelector("a, button")).toBe(skipLink);
    expect(skipLink.getAttribute("href")).toBe("#main-content");

    fireEvent.click(skipLink);

    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(document.activeElement).toBe(main);
  });
});
