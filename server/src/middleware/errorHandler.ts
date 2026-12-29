import type { NextFunction, Request, Response } from "express";

import { AppError } from "../lib/AppError.js";

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  const requestId = req.requestId ?? "unknown";

  if (err instanceof AppError) {
    return res.status(err.status).json({
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.errors?.length ? { errors: err.errors } : {}),
      requestId,
    });
  }

  const prismaCode =
    err &&
    typeof err === "object" &&
    "code" in err &&
    typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : null;

  if (prismaCode === "P2021" || prismaCode === "P2022") {
    return res.status(503).json({
      message:
        "The server database needs its latest update before this feature can be used.",
      requestId,
    });
  }

  if (prismaCode === "P1001") {
    return res.status(503).json({
      message:
        "The server cannot reach its database right now. Please try again shortly.",
      requestId,
    });
  }

  // Log the original error and stack trace
  console.error(`[${requestId}] Error:`, err);

  return res.status(500).json({
    message: "Internal Server Error",
    requestId,
  });
}
