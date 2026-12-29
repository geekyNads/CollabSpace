import type { Request, Response } from "express";
import { routeParam } from "../lib/routeParam.js";
import { badRequest } from "../lib/AppError.js";
import { advanceConnectedArchitecture, advancePublicArchitecture, exportRepositoryContext, getConnectedArchitecture, getPublicArchitecture, getPublicIssueContext, getRepoAtlasJob, getTaskCodeLinks, requestConnectedArchitecture, requestPublicArchitecture, setTaskCodeLinks } from "../services/repo-atlas.service.js";

export async function getConnectedRepoAtlas(req: Request, res: Response) {
  res.json(await getConnectedArchitecture(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId")));
}

export async function postConnectedRepoAtlas(req: Request, res: Response) {
  const idempotencyKey = req.header("Idempotency-Key");
  if (idempotencyKey && (idempotencyKey.length > 200 || !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey))) throw badRequest("Invalid Idempotency-Key.");
  res.status(202).json(await requestConnectedArchitecture(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId"), { mode: req.body?.mode, allowGemini: req.body?.allowGemini === true, ...(idempotencyKey ? { idempotencyKey } : {}) }));
}

export async function postConnectedRepoAtlasStep(req: Request, res: Response) {
  res.status(202).json(await advanceConnectedArchitecture(req.workspace!.id, req.user!.id, routeParam(req, "jobId"), req.body?.geminiApiKey));
}

export async function postRepositoryContextExport(req: Request, res: Response) {
  res.json(await exportRepositoryContext(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId"), req.body?.paths));
}

export async function getRepositoryTaskCodeLinks(req: Request, res: Response) {
  const number = Number(routeParam(req, "issueNumber"));
  if (!Number.isSafeInteger(number) || number < 1) throw badRequest("Issue number must be a positive integer.");
  res.json({ links: await getTaskCodeLinks(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId"), number) });
}

export async function putRepositoryTaskCodeLinks(req: Request, res: Response) {
  const number = Number(routeParam(req, "issueNumber"));
  if (!Number.isSafeInteger(number) || number < 1) throw badRequest("Issue number must be a positive integer.");
  res.json({ links: await setTaskCodeLinks(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId"), number, req.body?.links) });
}

export async function getRepoAtlasJobStatus(req: Request, res: Response) {
  res.json({ job: await getRepoAtlasJob(req.workspace!.id, req.user!.id, routeParam(req, "jobId")) });
}

export async function getPublicRepoAtlas(req: Request, res: Response) {
  const branch = typeof req.query.branch === "string" ? req.query.branch : undefined;
  res.json(await getPublicArchitecture(routeParam(req, "owner"), routeParam(req, "name"), branch));
}

export async function postPublicRepoAtlas(req: Request, res: Response) {
  const userId = req.user?.id ?? null;
  const rateLimitKey = userId ? `user:${userId}` : `ip:${req.ip || "anonymous"}`;
  const branch = typeof req.body?.branch === "string" ? req.body.branch : typeof req.query.branch === "string" ? req.query.branch : undefined;
  const idempotencyKey = req.header("Idempotency-Key");
  if (idempotencyKey && (idempotencyKey.length > 200 || !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey))) throw badRequest("Invalid Idempotency-Key.");
  res.status(202).json(await requestPublicArchitecture(userId, routeParam(req, "owner"), routeParam(req, "name"), rateLimitKey, branch, idempotencyKey, { mode: req.body?.mode }));
}

export async function postPublicRepoAtlasStep(req: Request, res: Response) {
  res.status(202).json(await advancePublicArchitecture(routeParam(req, "jobId"), req.body?.geminiApiKey));
}

export async function getPublicIssue(req: Request, res: Response) {
  const number = Number(routeParam(req, "issueNumber"));
  if (!Number.isSafeInteger(number) || number < 1) throw badRequest("Issue number must be a positive integer.");
  res.json(await getPublicIssueContext(routeParam(req, "owner"), routeParam(req, "name"), number));
}
