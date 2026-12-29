import type { RequestHandler } from "express";
import type { ZodSchema } from "zod";
import { badRequest } from "../lib/AppError.js";

export function validateBody(schema: ZodSchema): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      throw badRequest("Validation failed", errors);
    }

    req.body = result.data;

    next();
  };
}
