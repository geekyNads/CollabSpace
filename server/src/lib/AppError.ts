export class AppError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    if (code) this.code = code;
  }
}
export function badRequest(message: string) {
  return new AppError(message, 400);
}

export function notFound(message: string) {
  return new AppError(message, 404);
}

export function conflict(message: string, code?: string) {
  return new AppError(message, 409, code);
}

export function serviceUnavailable(message: string) {
  return new AppError(message, 503);
}

export function unauthorized(message = "Unauthorized") {
  return new AppError(message, 401);
}

export function forbidden(
  message = "Forbidden",
) {
  return new AppError(message, 403);
}
