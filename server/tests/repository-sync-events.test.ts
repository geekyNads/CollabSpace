import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";
import { setRealtimeServer } from "../src/realtime/server.js";
import { githubJSON } from "../src/services/github-api.service.js";
import { syncGithubRepository } from "../src/services/github-platform.service.js";
import { prisma } from "./setup.js";
import { createUser, createWorkspace } from "./factories.js";

vi.mock("../src/services/github-api.service.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/services/github-api.service.js")>(),
  githubJSON: vi.fn(),
}));

describe("repository sync events", () => {
  afterEach(() => setRealtimeServer(undefined as unknown as Server));

  async function syncFixture() {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    setRealtimeServer({ to } as unknown as Server);
    const user = await createUser();
    const workspace = await createWorkspace(user.id);
    const repository = await prisma.github_repositories.create({
      data: { workspace_id: workspace.id, connected_by: user.id, github_id: 8000001n, owner_login: "acme", name: "api", full_name: "acme/api", html_url: "https://github.com/acme/api" },
    });
    await prisma.github_repository_members.create({ data: { repository_id: repository.id, user_id: user.id, role: "MAINTAINER" } });
    return { emit, to, workspace, repository, sync: () => syncGithubRepository(user.id, workspace.id, repository.id) };
  }

  it("tells the workspace when a sync finishes, without repository details", async () => {
    vi.mocked(githubJSON).mockResolvedValue([]);
    const { emit, to, workspace, repository, sync } = await syncFixture();

    await sync();

    expect(to).toHaveBeenCalledWith(`workspace:${workspace.id}`);
    expect(emit).toHaveBeenCalledExactlyOnceWith("execution:event", { sequence: 1, resource: "repository", action: "updated", id: repository.id });
  });

  it("sends nothing when the sync fails", async () => {
    vi.mocked(githubJSON).mockRejectedValue(new Error("GitHub unavailable"));
    const { emit, sync } = await syncFixture();

    await expect(sync()).rejects.toThrow("GitHub unavailable");
    expect(emit).not.toHaveBeenCalled();
  });
});
