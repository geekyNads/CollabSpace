import type { Request, Response } from "express";
import { routeParam } from "../lib/routeParam.js";
import { badRequest } from "../lib/AppError.js";
import { exportRepositoryContext, getConnectedArchitecture, getPublicArchitecture, getRepoAtlasJob, getTaskCodeLinks, requestConnectedArchitecture, requestPublicArchitecture, setTaskCodeLinks } from "../services/repo-atlas.service.js";

export async function getConnectedRepoAtlas(req: Request, res: Response) {
  res.json(await getConnectedArchitecture(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId")));
}

export async function postConnectedRepoAtlas(req: Request, res: Response) {
  res.status(202).json(await requestConnectedArchitecture(req.workspace!.id, req.user!.id, routeParam(req, "repositoryId")));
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
  res.json(await getPublicArchitecture(routeParam(req, "owner"), routeParam(req, "name")));
}

export async function postPublicRepoAtlas(req: Request, res: Response) {
  res.status(202).json(await requestPublicArchitecture(req.user!.id, routeParam(req, "owner"), routeParam(req, "name")));
}
