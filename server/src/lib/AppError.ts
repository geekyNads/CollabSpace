export interface FieldValidationError {
  path: string;
  message: string;
}

interface AppErrorOptions {
  code?: string | undefined;
  errors?: FieldValidationError[] | undefined;
}

export class AppError extends Error {
  status: number;
  code?: string;
  errors?: FieldValidationError[];

  constructor(message: string, status: number, options: AppErrorOptions = {}) {
    super(message);
    this.status = status;
    if (options.code) this.code = options.code;
    if (options.errors?.length) {
      this.errors = options.errors.map((error) => ({ ...error }));
    }
  }
}

export function badRequest(message: string, errors?: FieldValidationError[]) {
  return new AppError(message, 400, { errors });
}

export function notFound(message: string) {
  return new AppError(message, 404);
}

export function conflict(message: string, code?: string) {
  return new AppError(message, 409, { code });
}

export function serviceUnavailable(message: string) {
  return new AppError(message, 503);
}

export function unauthorized(message = "Unauthorized") {
  return new AppError(message, 401);
}

export function forbidden(message = "Forbidden") {
  return new AppError(message, 403);
}
