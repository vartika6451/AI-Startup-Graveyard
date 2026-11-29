import { ValidationError } from "../validation/index.ts";

export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL";

export class ApiError extends Error {
  code: ErrorCode;
  status: number;
  headers: Record<string, string>;

  constructor(code: ErrorCode, status: number, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.headers = headers;
  }
}

export const errors = {
  badRequest: (message = "Malformed request") => new ApiError("BAD_REQUEST", 400, message),
  unauthenticated: () => new ApiError("UNAUTHENTICATED", 401, "Authentication required"),
  invalidCredentials: () => new ApiError("UNAUTHENTICATED", 401, "Invalid email or password"),
  forbidden: () => new ApiError("FORBIDDEN", 403, "You do not have permission to do this"),
  notFound: () => new ApiError("NOT_FOUND", 404, "Resource not found"),
  conflict: (message: string) => new ApiError("CONFLICT", 409, message),
  tooLarge: () => new ApiError("PAYLOAD_TOO_LARGE", 413, "Request body is too large"),
  rateLimited: (retryAfterSec: number) =>
    new ApiError("RATE_LIMITED", 429, "Too many requests. Try again later.", {
      "Retry-After": String(retryAfterSec),
    }),
};

export function newRequestId(): string {
  return globalThis.crypto.randomUUID();
}

export function errorResponse(
  code: ErrorCode,
  status: number,
  message: string,
  requestId: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return Response.json(
    { error: { code, message, requestId } },
    { status, headers: { ...extraHeaders, "X-Request-Id": requestId } },
  );
}

/**
 * Maps any thrown value to the standard error response. Unknown errors are
 * logged server-side with the request ID and reported to the client as a
 * generic INTERNAL error: no message, stack, or database detail is exposed.
 */
export function toErrorResponse(error: unknown, requestId: string): Response {
  if (error instanceof ApiError) {
    return errorResponse(error.code, error.status, error.message, requestId, error.headers);
  }
  if (error instanceof ValidationError) {
    return errorResponse("VALIDATION_FAILED", 400, error.message, requestId);
  }
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(`[${requestId}] Unhandled API error (${name})`, error);
  return errorResponse("INTERNAL", 500, "Something went wrong. Please try again.", requestId);
}

export const DEFAULT_MAX_BODY_BYTES = 32 * 1024;

/** Reads and parses a JSON body, enforcing a byte limit before and after reading. */
export async function readJsonBody(request: Request, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<unknown> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) throw errors.tooLarge();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw errors.tooLarge();
  try {
    return JSON.parse(text);
  } catch {
    throw errors.badRequest("Request body must be valid JSON");
  }
}
