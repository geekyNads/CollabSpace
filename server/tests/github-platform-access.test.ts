import { describe, expect, it } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { prisma } from "./setup.js";
import { addMember, createUser, createWorkspace, issueAccessToken } from "./factories.js";

async function repositoryFixture() {
  const maintainer = await createUser({ name: "Repository Maintainer" });
  const contributor = await createUser({ name: "Repository Contributor" });
  const workspace = await createWorkspace(maintainer.id, "Repository access test");
  await addMember(contributor.id, workspace.id, "MEMBER");

  const repository = await prisma.github_repositories.create({
    data: {
      workspace_id: workspace.id,
      connected_by: maintainer.id,
      github_id: BigInt(900000000000 + Math.floor(Math.random() * 1000000)),
      owner_login: "maintainer",
      name: "private-repository",
      full_name: "maintainer/private-repository",
      html_url: "https://github.com/maintainer/private-repository",
      sync_state: "READY",
    },
  });

  await prisma.github_repository_members.create({
    data: { repository_id: repository.id, user_id: maintainer.id, role: "MAINTAINER" },
  });

  return {
    maintainer,
    contributor,
    workspace,
    repository,
    maintainerToken: issueAccessToken(maintainer.id),
    contributorToken: issueAccessToken(contributor.id),
  };
}

describe("GitHub repository authorization", () => {
  it("does not reveal a repository to a workspace member who has not joined it", async () => {
    const fixture = await repositoryFixture();

    const list = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories`)
      .set("Authorization", `Bearer ${fixture.contributorToken}`);

    expect(list.status).toBe(200);
    expect(list.body.repositories).toEqual([]);

    const directLookup = await request(app)
      .get(`/api/workspaces/${fixture.workspace.id}/github/repositories/${fixture.repository.id}/members`)
      .set("Authorization", `Bearer ${fixture.contributorToken}`);

    expect(directLookup.status).toBe(404);
    expect(directLookup.body.message).toBe("Repository not found or you have not joined it.");
  });

  it("blocks a contributor from approving their own task claim", async () => {
    const fixture = await repositoryFixture();
    await prisma.github_repository_members.create({
      data: { repository_id: fixture.repository.id, user_id: fixture.contributor.id, role: "CONTRIBUTOR" },
    });
    const now = new Date();
    const issue = await prisma.github_issues.create({
      data: {
        repository_id: fixture.repository.id,
        github_id: 20001n,
        number: 25,
        title: "Secure task claim",
        assignees: [],
        labels: [],
        state: "open",
        created_at: now,
        updated_at: now,
        html_url: "https://github.com/maintainer/private-repository/issues/25",
      },
    });
    const claim = await prisma.github_issue_claims.create({
      data: { issue_id: issue.id, requester_id: fixture.contributor.id },
    });

    const response = await request(app)
      .post(`/api/workspaces/${fixture.workspace.id}/github/issues/${issue.id}/claims/${claim.id}/decision`)
      .set("Authorization", `Bearer ${fixture.contributorToken}`)
      .send({ decision: "APPROVE" });

    expect(response.status).toBe(404);
    const unchanged = await prisma.github_issue_claims.findUnique({ where: { id: claim.id } });
    expect(unchanged?.status).toBe("PENDING");
  });

  it("lists and marks only the signed-in user's notifications", async () => {
    const fixture = await repositoryFixture();
    const other = await createUser({ name: "Another contributor" });
    const own = await prisma.github_notifications.create({ data: { user_id: fixture.contributor.id, type: "TASK_ASSIGNED", title: "You were assigned", metadata: {} } });
    await prisma.github_notifications.create({ data: { user_id: other.id, type: "TASK_ASSIGNED", title: "Someone else", metadata: {} } });

    const list = await request(app)
      .get("/api/github/notifications")
      .set("Authorization", `Bearer ${fixture.contributorToken}`);

    expect(list.status).toBe(200);
    expect(list.body.unread).toBe(1);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]?.id).toBe(own.id);

    const markRead = await request(app)
      .patch(`/api/github/notifications/${own.id}/read`)
      .set("Authorization", `Bearer ${fixture.contributorToken}`);

    expect(markRead.status).toBe(204);
    const stored = await prisma.github_notifications.findUnique({ where: { id: own.id } });
    expect(stored?.read_at).toBeInstanceOf(Date);
  });
});
