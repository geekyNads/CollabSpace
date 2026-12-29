const GITHUB_API = "https://api.github.com";
const GITHUB_ARCHIVE_HOST = "codeload.github.com";

function responseError(response: Response) {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const retrySeconds = Number(response.headers.get("retry-after"));
  const resetSeconds = Number(response.headers.get("x-ratelimit-reset"));
  const limited = response.status === 429 || (response.status === 403 && (remaining === "0" || response.headers.has("retry-after")));
  const error = new Error(response.status === 404 ? "REPOSITORY_UNAVAILABLE_OR_NOT_ACCESSIBLE" : `GITHUB_REQUEST_FAILED_${response.status}`);
  Object.assign(error, {
    status: response.status,
    retryable: limited || response.status === 408 || response.status >= 500,
    retryAfterMs: retrySeconds > 0 ? retrySeconds * 1000 : resetSeconds > 0 ? Math.max(0, resetSeconds * 1000 - Date.now()) : 0,
  });
  return error;
}

function githubNetworkError(error: unknown) {
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  const message = timedOut ? "GitHub repository archive request timed out." : "Unable to connect to GitHub repository archive.";
  return Object.assign(new Error(message), { retryable: true, cause: error });
}

function trustedArchiveLocation(location: string, owner: string, repository: string) {
  const url = new URL(location, GITHUB_API);
  const repositoryPath = `/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/`.toLowerCase();
  if (url.protocol !== "https:" || url.hostname !== GITHUB_ARCHIVE_HOST || url.port || url.username || url.password || !url.pathname.toLowerCase().startsWith(repositoryPath)) {
    throw new Error("UNSAFE_GITHUB_ARCHIVE_REDIRECT");
  }
  return url;
}

/**
 * GitHub's repository tarball endpoint redirects to codeload.github.com.
 * Validate that redirect explicitly, and never forward a repository token to
 * the download host. GitHub documents that private-repository redirect URLs are temporary.
 */
export async function fetchGithubRepositoryArchive(input: {
  owner: string;
  repository: string;
  commitSha: string;
  token?: string;
  timeoutMs?: number;
}) {
  const owner = encodeURIComponent(input.owner);
  const repository = encodeURIComponent(input.repository);
  const commitSha = encodeURIComponent(input.commitSha);
  const apiUrl = new URL(`/repos/${owner}/${repository}/tarball/${commitSha}`, GITHUB_API);
  const timeoutMs = input.timeoutMs ?? 20_000;
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(apiUrl, {
      headers: {
        accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "GitCollab-Architecture",
        ...(input.token ? { authorization: `Bearer ${input.token}` } : {}),
      },
      redirect: "manual",
      signal,
    });
  } catch (error) {
    throw githubNetworkError(error);
  }

  if (![301, 302, 303, 307, 308].includes(response.status)) {
    if (!response.ok) throw responseError(response);
    return response;
  }

  const location = response.headers.get("location");
  if (!location) throw new Error("GITHUB_ARCHIVE_REDIRECT_MISSING_LOCATION");
  const archiveUrl = trustedArchiveLocation(location, input.owner, input.repository);
  try {
    response = await fetch(archiveUrl, {
      // Authorization is intentionally omitted: the validated redirect URL
      // itself is the temporary download location for private repositories.
      headers: { "User-Agent": "GitCollab-Architecture" },
      redirect: "error",
      signal,
    });
  } catch (error) {
    throw githubNetworkError(error);
  }
  if (!response.ok) throw responseError(response);
  return response;
}
