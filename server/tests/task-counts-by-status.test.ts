import { describe, expect, it } from "vitest";
import { getTaskCountsByStatus } from "../src/repositories/task.repository.js";
import { createProject, createUser, createWorkspace } from "./factories.js";
import { prisma } from "./setup.js";

describe("getTaskCountsByStatus", () => {
  it("returns no groups for an empty project", async () => {
    const user = await createUser();
    const workspace = await createWorkspace(user.id);
    const project = await createProject(workspace.id);

    expect(await getTaskCountsByStatus(project.id, workspace.id)).toEqual([]);
  });

  it("returns sorted string counts scoped to the project and workspace", async () => {
    const user = await createUser();
    const workspace = await createWorkspace(user.id);
    const otherWorkspace = await createWorkspace(user.id);
    const project = await createProject(workspace.id);
    const otherProject = await createProject(workspace.id);

    await prisma.tasks.createMany({
      data: ["TODO", "DONE", "IN_PROGRESS", "TODO"].map((status, index) => ({
        title: `Task ${index}`,
        project_id: project.id,
        workspace_id: workspace.id,
        status,
      })),
    });
    await prisma.tasks.create({
      data: {
        title: "Outside the project",
        project_id: otherProject.id,
        workspace_id: workspace.id,
      },
    });

    expect(await getTaskCountsByStatus(project.id, workspace.id)).toEqual([
      { status: "DONE", task_count: "1" },
      { status: "IN_PROGRESS", task_count: "1" },
      { status: "TODO", task_count: "2" },
    ]);
    expect(await getTaskCountsByStatus(project.id, otherWorkspace.id)).toEqual([]);
  });
});
