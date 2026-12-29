import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError, badRequest } from "../../src/lib/AppError.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";
import { validateBody } from "../../src/middleware/validateBody.js";

function runValidation(schema: Parameters<typeof validateBody>[0], body: unknown) {
  const req = { body, requestId: "test-request" };
  const next = vi.fn();
  let error: unknown;
  try {
    validateBody(schema)(req as never, {} as never, next);
  } catch (caught) {
    error = caught;
  }
  return { req, next, error };
}

function renderError(error: unknown) {
  const req = { requestId: "test-request" };
  const res = {
    status: vi.fn(() => res),
    json: vi.fn(() => res),
  };
  errorHandler(error, req as never, res as never, vi.fn());
  return res;
}

describe("validateBody field-level errors", () => {
  it("returns a single field error", () => {
    const { next, error } = runValidation(
      z.object({ name: z.string().min(3) }),
      { name: "Al" },
    );
    expect(next).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 400, message: "Validation failed" });
    expect((error as AppError).errors).toEqual([
      { path: "name", message: expect.any(String) },
    ]);
  });

  it("returns multiple nested field errors in one response", () => {
    const { error } = runValidation(
      z.object({
        user: z.object({
          email: z.string().min(10),
          age: z.number().min(18),
        }),
      }),
      { user: { email: "a@b.co", age: 12 } },
    );
    expect((error as AppError).errors?.map((item) => item.path)).toEqual([
      "user.email",
      "user.age",
    ]);
    const res = renderError(error);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Validation failed",
        requestId: "test-request",
        errors: expect.arrayContaining([
          expect.objectContaining({ path: "user.email" }),
          expect.objectContaining({ path: "user.age" }),
        ]),
      }),
    );
  });

  it("uses an empty path for a root-level error", () => {
    const { error } = runValidation(
      z
        .object({ start: z.number(), end: z.number() })
        .refine((data) => data.start < data.end, {
          message: "start must be before end",
        }),
      { start: 2, end: 1 },
    );
    expect((error as AppError).errors).toEqual([
      { path: "", message: "start must be before end" },
    ]);
  });

  it("does not echo submitted values in field errors", () => {
    const secret = "do-not-echo-this-value";
    const { error } = runValidation(
      z.object({ password: z.string().min(40) }),
      { password: secret },
    );
    expect(JSON.stringify((error as AppError).errors)).not.toContain(secret);
    const res = renderError(error);
    expect(JSON.stringify(res.json.mock.calls)).not.toContain(secret);
  });

  it("passes the parsed and transformed body to the handler", () => {
    const { req, next, error } = runValidation(
      z.object({
        name: z.string().trim(),
        count: z.string().transform(Number),
      }),
      { name: "  Ada  ", count: "3" },
    );
    expect(error).toBeUndefined();
    expect(req.body).toEqual({ name: "Ada", count: 3 });
    expect(next).toHaveBeenCalledOnce();
  });

  it("omits errors for a plain AppError", () => {
    const res = renderError(badRequest("Plain bad request"));
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Plain bad request",
      requestId: "test-request",
    });
  });

  it("does not expose internal error details", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = renderError(new Error("secret database failure"));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      message: "Internal Server Error",
      requestId: "test-request",
    });
    expect(JSON.stringify(res.json.mock.calls)).not.toContain("secret");
    log.mockRestore();
  });
});
