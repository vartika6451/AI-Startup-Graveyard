import { newRequestId, toErrorResponse } from "./errors.ts";

function withRequestId(response: Response, requestId: string): Response {
  if (!response.headers.has("X-Request-Id")) response.headers.set("X-Request-Id", requestId);
  return response;
}

/** Wraps a route handler: request ID, standard error shape, no leaked internals. */
export function withApi(
  handler: (request: Request, requestId: string) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const requestId = newRequestId();
    try {
      return withRequestId(await handler(request, requestId), requestId);
    } catch (error) {
      return toErrorResponse(error, requestId);
    }
  };
}

/** Same as withApi for dynamic routes. Next.js 15 passes params as a Promise. */
export function withApiParams<P>(
  handler: (request: Request, params: P, requestId: string) => Promise<Response>,
): (request: Request, context: { params: Promise<P> }) => Promise<Response> {
  return async (request, context) => {
    const requestId = newRequestId();
    try {
      const params = await context.params;
      return withRequestId(await handler(request, params, requestId), requestId);
    } catch (error) {
      return toErrorResponse(error, requestId);
    }
  };
}
