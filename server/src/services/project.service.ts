import { z } from "zod";
import {
  findProjectsByWorkspace,
  createProject,
  deleteProject,
  setProjectOutcome,
} from "../repositories/project.repository.js";
import { findWorkspaceMembership } from "../repositories/workspace.repository.js";
import type { Project } from "../types/project.js";
import { badRequest, forbidden, notFound } from "../lib/AppError.js";
import { writeAuditLog } from "./audit.service.js";
import { prisma } from "../db/prisma.js";

async function verifyWorkspaceMember(
  workspaceId: string,
  userId: string,
) {
  const membership = await findWorkspaceMembership(
    workspaceId,
    userId,
  );

  if (!membership) {
    throw forbidden("You are not a member of this workspace");
  }
}

export async function getProjectsByWorkspace(
  workspaceId: string,
  userId: string,
) {
  await verifyWorkspaceMember(workspaceId, userId);

  return findProjectsByWorkspace(workspaceId);
}

export async function createProjectService(
  workspaceId: string,
  userId: string,
  name: string,
  description: string | undefined,
  outcomeId?: string,
) {
  await verifyWorkspaceMember(workspaceId, userId);

  if (name.trim() === "") {
    throw badRequest("Project name is required");
  }

  if (outcomeId && !(await prisma.outcomes.findFirst({ where: { id: outcomeId, workspace_id: workspaceId }, select: { id: true } }))) {
    throw badRequest("Outcome not found in this workspace");
  }

  const project = await createProject(
      workspaceId,
      name,
      description,
      outcomeId,
    );



  await writeAuditLog({
      workspaceId,
      actorId: userId,
      action: "PROJECT_CREATED",
      targetType: "PROJECT",
      targetId: project.id,
      metadata: {
        name: project.name,
      },
    });



  return project;
}

export async function deleteProjectService(
  projectId: string,
  workspaceId: string,
  userId: string,
) {
  // PostgreSQL rejects malformed UUIDs with an error, but no project can have one.
  if (!z.guid().safeParse(projectId).success) {
    throw notFound("Project not found");
  }

  return prisma.$transaction(async (tx) => {
    const result = await deleteProject(
      projectId,
      workspaceId,
      tx,
    );

    await writeAuditLog({
      workspaceId,
      actorId: userId,
      action: "PROJECT_DELETED",
      targetType: "PROJECT",
      targetId: projectId,
      metadata: {},
    }, tx);

    return result;
  });
}

export async function setProjectOutcomeService(projectId: string, workspaceId: string, outcomeId: string | null) {
  if (outcomeId && !(await prisma.outcomes.findFirst({ where: { id: outcomeId, workspace_id: workspaceId }, select: { id: true } }))) {
    throw badRequest("Outcome not found in this workspace");
  }
  return setProjectOutcome(projectId, workspaceId, outcomeId);
}
