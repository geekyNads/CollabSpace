import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const mockFindWorkspaceMembership = vi.fn();
const mockPrisma = {
  projects: { findFirst: vi.fn() },
  tasks: { findMany: vi.fn() },
  task_dependencies: { findMany: vi.fn() },
  task_status_history: { groupBy: vi.fn() },
  execution_plans: { findFirst: vi.fn() },
  task_truth: { findMany: vi.fn() },
  task_evidence: { findMany: vi.fn() },
};

vi.mock("../../src/repositories/workspace.repository.js", () => ({
  findWorkspaceMembership: mockFindWorkspaceMembership,
}));

vi.mock("../../src/db/prisma.js", () => ({
  prisma: mockPrisma,
}));

const { getProjectDeliveryHealth } = await import("../../src/services/delivery-health.service.js");
const { getHealth } = await import("../../src/controllers/delivery-health.controller.js");

const REF = new Date("2026-10-20T12:00:00.000Z");

describe("getProjectDeliveryHealth service & controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindWorkspaceMembership.mockResolvedValue({ user_id: "user-1", workspace_id: "ws-1", role: "MEMBER" });
    mockPrisma.projects.findFirst.mockResolvedValue({ id: "proj-1", outcome_id: "out-1", name: "Delivery Project" });
    mockPrisma.tasks.findMany.mockResolvedValue([
      {
        id: "t-1",
        title: "Implement forecast",
        status: "IN_PROGRESS",
        completed: false,
        created_at: new Date("2026-10-01T00:00:00.000Z"),
        updated_at: new Date("2026-10-18T00:00:00.000Z"),
        due_date: new Date("2026-10-30T00:00:00.000Z"),
        plan_snapshots: [{ duration_days: 4, planned_end: new Date("2026-10-30T00:00:00.000Z") }],
      },
    ]);
    mockPrisma.task_dependencies.findMany.mockResolvedValue([]);
    mockPrisma.task_status_history.groupBy.mockResolvedValue([
      { task_id: "c-1", _count: { task_id: 1 } },
      { task_id: "c-2", _count: { task_id: 1 } },
      { task_id: "c-3", _count: { task_id: 1 } },
    ]);
    mockPrisma.execution_plans.findFirst.mockResolvedValue({
      tasks: [{ planned_end: new Date("2026-11-10T00:00:00.000Z") }],
    });
    mockPrisma.task_truth.findMany.mockResolvedValue([
      {
        task_id: "t-1",
        declared_status: "IN_PROGRESS",
        observed_status: "IN_PROGRESS",
        confidence: 0.9,
        explanation: "PR open",
        evidence_count: 1,
        reconciled_at: new Date("2026-10-19T00:00:00.000Z"),
      },
    ]);
    mockPrisma.task_evidence.findMany.mockResolvedValue([
      {
        id: "ev-1",
        task_id: "t-1",
        evidence_type: "PULL_REQUEST_OPEN",
        observed_status: "IN_PROGRESS",
        confidence: 0.9,
        captured_at: new Date("2026-10-19T00:00:00.000Z"),
      },
    ]);
  });

  it("scopes completions and evidence to the project and referenceDate and produces deterministic output", async () => {
    const first = await getProjectDeliveryHealth("ws-1", "proj-1", "user-1", { referenceDate: REF });
    const second = await getProjectDeliveryHealth("ws-1", "proj-1", "user-1", { referenceDate: REF });

    expect(first).toEqual(second);
    expect(first.referenceDate).toBe(REF.toISOString());
    expect(first.forecast.confidence).toBe("MEDIUM");
    expect(first.measurements.kind).toBe("MEASURED_FACTS");
    expect(first.forecast.kind).toBe("FORECAST_ESTIMATE");

    expect(mockPrisma.task_status_history.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspace_id: "ws-1",
          tasks: { project_id: "proj-1" },
          to_status: "DONE",
          changed_at: {
            gte: new Date(REF.getTime() - 28 * 86_400_000),
            lte: REF,
          },
        }),
      }),
    );

    expect(mockPrisma.task_evidence.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspace_id: "ws-1",
          project_id: "proj-1",
          captured_at: { lte: REF },
        }),
      }),
    );
  });

  it("rejects non-members, missing projects, and invalid referenceDate inputs", async () => {
    mockFindWorkspaceMembership.mockResolvedValueOnce(null);
    await expect(getProjectDeliveryHealth("ws-1", "proj-1", "user-1", { referenceDate: REF })).rejects.toThrow(
      "You are not a member of this workspace",
    );

    mockPrisma.projects.findFirst.mockResolvedValueOnce(null);
    await expect(getProjectDeliveryHealth("ws-1", "proj-1", "user-1", { referenceDate: REF })).rejects.toThrow(
      "Project not found",
    );

    await expect(
      getProjectDeliveryHealth("ws-1", "proj-1", "user-1", { referenceDate: new Date("not-a-date") }),
    ).rejects.toThrow("Invalid referenceDate");
  });

  it("passes valid referenceDate query parameter from controller and rejects invalid ones", async () => {
    const json = vi.fn();
    const res = { json } as unknown as Response;

    const reqValid = {
      workspace: { id: "ws-1" },
      user: { id: "user-1" },
      params: { projectId: "proj-1" },
      query: { referenceDate: REF.toISOString() },
    } as unknown as Request;

    await getHealth(reqValid, res);
    expect(json).toHaveBeenCalledTimes(1);
    const payload = json.mock.calls[0]![0] as { health: Awaited<ReturnType<typeof getProjectDeliveryHealth>> };
    expect(payload.health.referenceDate).toBe(REF.toISOString());
    expect(payload.health.project).toEqual({ id: "proj-1", name: "Delivery Project" });

    const reqInvalid = {
      workspace: { id: "ws-1" },
      user: { id: "user-1" },
      params: { projectId: "proj-1" },
      query: { referenceDate: "not-a-valid-date" },
    } as unknown as Request;

    await expect(getHealth(reqInvalid, res)).rejects.toThrow("Invalid referenceDate query parameter");
  });
});
