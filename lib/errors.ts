/** Tells the browser why Drive is unreachable, whatever the message says. */
export type DriveErrorCode = "DRIVE_SESSION_EXPIRED" | "DRIVE_NOT_CONFIGURED";

export interface ErrorResponsePayload {
  error?: string;
  code?: DriveErrorCode;
  protected?: boolean;
  folderId?: string;
  isLocalAuthNeeded?: boolean;
}

export interface RequestErrorOptions {
  status?: number;
  code?: DriveErrorCode;
  isProtected?: boolean;
  isLocalAuthNeeded?: boolean;
  folderId?: string;
  cause?: unknown;
}

export class RequestError extends Error {
  status?: number;
  code?: DriveErrorCode;
  isProtected: boolean;
  isLocalAuthNeeded: boolean;
  folderId?: string;

  constructor(message: string, options: RequestErrorOptions = {}) {
    super(message);
    this.name = "RequestError";
    this.status = options.status;
    this.code = options.code;
    this.isProtected = options.isProtected ?? false;
    this.isLocalAuthNeeded = options.isLocalAuthNeeded ?? false;
    this.folderId = options.folderId;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function getErrorMessage(
  error: unknown,
  fallback: string = "Unknown error",
): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === "string" && error.length > 0) {
    return error;
  }

  return fallback;
}
