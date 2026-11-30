export type ServiceErrorCode = "NOT_FOUND" | "INVALID";

/** Thrown by intelligence services. Routes map NOT_FOUND to 404 and INVALID to 400. */
export class ServiceError extends Error {
  code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message: string) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
  }
}
