import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { writeAuditLog } from "../src/services/audit.service.js";
import { prisma } from "./setup.js";
import { createProject, createTask, createTwoTenantFixture } from "./factories.js";

vi.mock("../src/services/audit.service.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/services/audit.service.js")>();
  return { ...original, writeAuditLog: vi.fn(original.writeAuditLog) };
});

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe("audited task creation and project deletion", () => {
  let fixture: Awaited<ReturnType<typeof createTwoTenantFixture>>;
  let project: Awaited<ReturnType<typeof createProject>>;

  beforeEach(async () => {
    vi.mocked(writeAuditLog).mockReset();
    fixture = await createTwoTenantFixture();
    project = await createProject(fixture.workspaceA.id);
  });

  const postTask = () =>
    request(app)
      .post(`/api/projects/${project.id}/tasks?workspaceId=${fixture.workspaceA.id}`)
      .set("Authorization", `Bearer ${fixture.tokenA}`)
      .set("Idempotency-Key", randomUUID())
      .send({ title: "Audited task" });

  const removeProject = (projectId: string) =>
    request(app)
      .delete(`/api/workspaces/${fixture.workspaceA.id}/projects/${projectId}`)
      .set("Authorization", `Bearer ${fixture.tokenA}`);

  const failNextAudit = () => {
    vi.mocked(writeAuditLog).mockRejectedValueOnce(new Error("audit unavailable"));
    return vi.spyOn(console, "error").mockImplementation(() => {});
  };

  it("saves a new task together with its audit entry", async () => {
    const response = await postTask();

    expect(response.status).toBe(201);
    expect(await prisma.audit_log.count({ where: { action: "TASK_CREATED", target_id: response.body.data.id } })).toBe(1);
  });

  it("does not keep the task when its audit entry fails, so a retry creates it once", async () => {
    const errorLog = failNextAudit();
    const response = await postTask();
    errorLog.mockRestore();

    expect(response.status).toBe(500);
    expect(await prisma.tasks.count({ where: { project_id: project.id } })).toBe(0);

    expect((await postTask()).status).toBe(201);
    expect(await prisma.tasks.count({ where: { project_id: project.id } })).toBe(1);
  });

  it("deletes a project together with its audit entry", async () => {
    const response = await removeProject(project.id);

    expect(response.status).toBe(200);
    expect(await prisma.projects.count({ where: { id: project.id } })).toBe(0);
    expect(await prisma.audit_log.count({ where: { action: "PROJECT_DELETED", target_id: project.id } })).toBe(1);
  });

  it("keeps the project and its tasks, and logs the real error, when the audit entry fails", async () => {
    await createTask(project.id, fixture.workspaceA.id);
    const errorLog = failNextAudit();
    const response = await removeProject(project.id);
    const logged = errorLog.mock.calls.flat();
    errorLog.mockRestore();

    expect(response.status).toBe(500);
    expect(response.body.message).not.toBe("Project not found");
    expect(logged).toContainEqual(expect.objectContaining({ message: "audit unavailable" }));
    expect(await prisma.projects.count({ where: { id: project.id } })).toBe(1);
    expect(await prisma.tasks.count({ where: { project_id: project.id } })).toBe(1);
  });

  it.each([
    ["a missing", () => MISSING_ID],
    ["a malformed", () => "not-a-uuid"],
    ["another workspace's", () => fixture.projectB.id],
  ])("returns 404 for %s project ID without writing an audit entry", async (_label, projectId) => {
    const response = await removeProject(projectId());

    expect(response.status).toBe(404);
    expect(response.body.message).toBe("Project not found");
    expect(writeAuditLog).not.toHaveBeenCalled();
    expect(await prisma.projects.count({ where: { id: fixture.projectB.id } })).toBe(1);
  });
});
