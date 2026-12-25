import { prisma } from "../db/prisma.js";
import { badRequest, forbidden } from "../lib/AppError.js";
import {
  calculateDeliveryHealth,
  COMPLETION_WINDOW_DAYS,
  type DeliveryHealthResult,
} from "../lib/delivery-health.js";
import type { GraphEdge } from "../lib/graph/graph.js";
import { findWorkspaceMembership } from "../repositories/workspace.repository.js";

export type { DeliveryHealthResult } from "../lib/delivery-health.js";
export { calculateDeliveryHealth } from "../lib/delivery-health.js";

export interface GetProjectDeliveryHealthOptions {
  referenceDate?: Date;
}

/**
 * Loads project tasks, dependencies, completion history, baseline plan, reconciled
 * truths, and task evidence from PostgreSQL and computes delivery health and forecasts
 * deterministically as of the provided referenceDate (or current UTC time if omitted).
 */
export async function getProjectDeliveryHealth(
  workspaceId: string,
  projectId: string,
  userId: string,
  options?: GetProjectDeliveryHealthOptions,
): Promise<DeliveryHealthResult> {
  if (!(await findWorkspaceMembership(workspaceId, userId))) {
    throw forbidden("You are not a member of this workspace");
  }

  let referenceDate: Date;
  if (options?.referenceDate !== undefined) {
    if (!(options.referenceDate instanceof Date) || Number.isNaN(options.referenceDate.getTime())) {
      throw badRequest("Invalid referenceDate");
    }
    referenceDate = new Date(options.referenceDate.getTime());
  } else {
    referenceDate = new Date();
  }

  const project = await prisma.projects.findFirst({
    where: { id: projectId, workspace_id: workspaceId },
    select: { id: true, outcome_id: true, name: true },
  });
  if (!project) throw badRequest("Project not found");

  const windowStart = new Date(referenceDate.getTime() - COMPLETION_WINDOW_DAYS * 86_400_000);
  const [tasks, edges, completions, baseline, truths, evidence] = await Promise.all([
    prisma.tasks.findMany({
      where: { workspace_id: workspaceId, project_id: projectId },
      orderBy: { id: "asc" },
      select: {
        id: true,
        title: true,
        status: true,
        completed: true,
        created_at: true,
        updated_at: true,
        due_date: true,
        plan_snapshots: {
          select: { duration_days: true, planned_end: true },
          orderBy: [{ plans: { version: "desc" } }, { order_index: "asc" }],
          take: 1,
        },
      },
    }),
    prisma.task_dependencies.findMany({
      where: { workspace_id: workspaceId, project_id: projectId },
      orderBy: [
        { predecessor_task_id: "asc" },
        { successor_task_id: "asc" },
        { dependency_type: "asc" },
      ],
      select: { predecessor_task_id: true, successor_task_id: true, dependency_type: true },
    }),
    prisma.task_status_history.groupBy({
      by: ["task_id"],
      where: {
        workspace_id: workspaceId,
        tasks: { project_id: projectId },
        to_status: "DONE",
        changed_at: { gte: windowStart, lte: referenceDate },
      },
      orderBy: { task_id: "asc" },
      _count: { task_id: true },
    }),
    project.outcome_id
      ? prisma.execution_plans.findFirst({
          where: { workspace_id: workspaceId, outcome_id: project.outcome_id },
          orderBy: { version: "desc" },
          include: { tasks: { select: { planned_end: true } } },
        })
      : Promise.resolve(null),
    prisma.task_truth.findMany({
      where: { workspace_id: workspaceId, project_id: projectId },
      orderBy: { task_id: "asc" },
    }),
    prisma.task_evidence.findMany({
      where: {
        workspace_id: workspaceId,
        project_id: projectId,
        captured_at: { lte: referenceDate },
      },
      orderBy: [{ captured_at: "asc" }, { task_id: "asc" }, { id: "asc" }],
      select: {
        id: true,
        task_id: true,
        evidence_type: true,
        observed_status: true,
        confidence: true,
        captured_at: true,
      },
    }),
  ]);

  return calculateDeliveryHealth({
    project: { id: project.id, name: project.name },
    referenceDate,
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      completed: task.completed,
      createdAt: task.created_at,
      updatedAt: task.updated_at,
      dueDate: task.due_date,
      plannedDurationDays: task.plan_snapshots[0]?.duration_days ?? null,
      plannedEnd: task.plan_snapshots[0]?.planned_end ?? null,
    })),
    edges: edges.map((edge) => ({
      from: edge.predecessor_task_id,
      to: edge.successor_task_id,
      type: (edge.dependency_type ?? "FINISH_TO_START") as NonNullable<GraphEdge["type"]>,
    })),
    completions: completions.map((item) => ({ taskId: item.task_id })),
    baselinePlannedEnds: (baseline?.tasks ?? [])
      .map((task) => task.planned_end)
      .filter((value): value is Date => value instanceof Date),
    truths: truths.map((truth) => ({
      taskId: truth.task_id,
      declaredStatus: truth.declared_status,
      observedStatus: truth.observed_status,
      confidence: truth.confidence,
      explanation: truth.explanation,
      evidenceCount: truth.evidence_count,
      reconciledAt: truth.reconciled_at,
    })),
    evidence: evidence.map((item) => ({
      id: item.id,
      taskId: item.task_id,
      evidenceType: item.evidence_type,
      observedStatus: item.observed_status,
      confidence: item.confidence,
      capturedAt: item.captured_at,
    })),
  });
}
