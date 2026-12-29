import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGithubRepositoryArchive } from "../../src/lib/repo-atlas/github-archive.js";

afterEach(() => vi.unstubAllGlobals());

describe("GitHub repository archive downloads", () => {
  it("follows the GitHub codeload redirect without forwarding the repository token", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://codeload.github.com/facebook/react/legacy.tar.gz/abc123" } }))
      .mockResolvedValueOnce(new Response("archive-bytes", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await fetchGithubRepositoryArchive({ owner: "facebook", repository: "react", commitSha: "abc123", token: "private-token" });

    expect(await response.text()).toBe("archive-bytes");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://api.github.com/repos/facebook/react/tarball/abc123");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization")).toBe("Bearer private-token");
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe("https://codeload.github.com/facebook/react/legacy.tar.gz/abc123");
    expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).has("authorization")).toBe(false);
  });

  it("rejects redirects outside the requested repository on GitHub's codeload host", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://codeload.github.com/another/repo/legacy.tar.gz/abc123" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchGithubRepositoryArchive({ owner: "facebook", repository: "react", commitSha: "abc123" })).rejects.toThrow("UNSAFE_GITHUB_ARCHIVE_REDIRECT");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects redirects to non-GitHub download hosts", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://example.com/facebook/react/archive" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchGithubRepositoryArchive({ owner: "facebook", repository: "react", commitSha: "abc123" })).rejects.toThrow("UNSAFE_GITHUB_ARCHIVE_REDIRECT");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces a real network timeout as retryable instead of treating redirects as timeouts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));

    await expect(fetchGithubRepositoryArchive({ owner: "facebook", repository: "react", commitSha: "abc123" }))
      .rejects.toMatchObject({ message: "GitHub repository archive request timed out.", retryable: true });
  });
});
