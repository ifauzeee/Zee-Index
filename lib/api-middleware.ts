import { NextResponse, type NextRequest } from "next/server";
import type { Session } from "next-auth";
import type { z } from "zod";
import { ERROR_MESSAGES } from "@/lib/constants";
import type { ApiKeyData } from "@/lib/api-key";
import type { RateLimitType } from "@/lib/ratelimit";
import { constantTimeEqual } from "@/lib/security";
import { isPending2FA } from "@/lib/verified-session";

type MaybePromise<T> = T | Promise<T>;

type ApiRole = "public" | "user" | "editor" | "admin";

type ZodSchema = z.ZodTypeAny;

type InferSchema<TSchema> = TSchema extends ZodSchema
  ? z.infer<TSchema>
  : undefined;

interface RouteHandlerContext<
  TBody = undefined,
  TQuery = undefined,
  TParams = Record<string, string>,
  TSession extends Session | null = Session | null,
> {
  request: NextRequest;
  session: TSession;
  body: TBody;
  query: TQuery;
  params: TParams;
  requestId: string;
}

interface RouteContextInput {
  params?: unknown;
}

export class ApiRouteError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiRouteError";
    this.status = status;
    this.details = details;
  }
}

interface CreateRouteOptions<
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
> {
  role?: ApiRole;
  includeSession?: boolean;
  requireEmail?: boolean;
  rateLimit?: RateLimitType | false;
  bodySchema?: TBodySchema;
  querySchema?: TQuerySchema;
  paramsSchema?: TParamsSchema;
  internalErrorMessage?: string;
  /** Permission an API key needs for this route (e.g. "files:write"). On
   *  editor and admin routes such a key replaces the session. Without this
   *  option a route that needs a session does not accept API keys. */
  permission?: string;
  /** Allow a session that has not completed 2FA yet (used by the 2FA
   *  verification routes themselves). Any other route rejects such a session. */
  allowPending2FA?: boolean;
}

type SessionForRole<TRole extends ApiRole> = TRole extends "public"
  ? Session | null
  : Session;

/**
 * Whether a browser sent this change from another site. SameSite=Lax cookies
 * still travel with requests from a sibling subdomain. API keys are exempt:
 * a browser never attaches those by itself.
 */
function isCrossSiteChange(request: NextRequest): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  if (request.headers.get("x-auth-method") === "api-key") return false;
  const origin = request.headers.get("origin");
  const appUrl = process.env.NEXTAUTH_URL;
  return !!origin && !!appUrl && origin !== new URL(appUrl).origin;
}

async function loadAuth() {
  const authModule = await import("@/auth");
  return authModule.auth;
}

/**
 * The API key behind this request, or null. The key itself is checked again
 * here, so a forged x-auth-method header can never grant access.
 */
async function loadApiKey(request: NextRequest): Promise<ApiKeyData | null> {
  if (request.headers.get("x-auth-method") !== "api-key") return null;
  const { validateApiKey } = await import("@/lib/api-key");
  return validateApiKey(
    request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "",
  );
}

/** Session for a key: the role its route needs, and no email. */
function apiKeySession(apiKey: ApiKeyData, role: "editor" | "admin"): Session {
  return {
    user: {
      name: apiKey.name,
      role: role === "admin" ? "ADMIN" : "EDITOR",
      isGuest: false,
    },
    expires: new Date(Date.now() + 60_000).toISOString(),
  };
}

async function loadLogger() {
  const loggerModule = await import("@/lib/logger");
  return loggerModule.logger;
}

async function loadRateLimitHelpers() {
  const ratelimitModule = await import("@/lib/ratelimit");
  return {
    checkRateLimit: ratelimitModule.checkRateLimit,
    createRateLimitResponse: ratelimitModule.createRateLimitResponse,
  };
}

function isPromiseLike(value: unknown): value is Promise<unknown> {
  return !!value && typeof value === "object" && "then" in value;
}

async function resolveParams<TParams>(params: unknown): Promise<TParams> {
  if (isPromiseLike(params)) {
    return (await params) as TParams;
  }

  return (params ?? {}) as TParams;
}

export function isAuthorized(role: ApiRole, session: Session | null): boolean {
  if (role === "public") return true;
  if (!session?.user) return false;

  const userRole = session.user.role;
  const isGuest = session.user.isGuest === true || userRole === "GUEST";

  if (role === "user") {
    return !isGuest;
  }
  if (role === "editor") {
    return !isGuest && (userRole === "ADMIN" || userRole === "EDITOR");
  }

  return !isGuest && userRole === "ADMIN";
}

function parseWithSchema<TSchema extends ZodSchema | undefined>(
  schema: TSchema,
  value: unknown,
  defaultMessage: string,
): InferSchema<TSchema> {
  if (!schema) {
    return undefined as InferSchema<TSchema>;
  }

  const validation = schema.safeParse(value);
  if (!validation.success) {
    throw new ApiRouteError(400, defaultMessage, validation.error.issues);
  }

  return validation.data as InferSchema<TSchema>;
}

async function parseJsonBody(request: NextRequest): Promise<unknown> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return undefined;
  }

  return await request.json();
}

function withRequestId(response: Response, requestId: string): Response {
  response.headers.set("X-Request-Id", requestId);
  return response;
}

async function handleRouteError(
  request: NextRequest,
  requestId: string,
  error: unknown,
  internalErrorMessage?: string,
) {
  if (error instanceof ApiRouteError) {
    return withRequestId(
      NextResponse.json(
        {
          error: error.message,
          details: error.details,
        },
        { status: error.status },
      ),
      requestId,
    );
  }

  const logger = await loadLogger();
  logger.error(
    {
      err: error,
      requestId,
      url: request.url,
      method: request.method,
    },
    "[API] Route handler failed",
  );

  return withRequestId(
    NextResponse.json(
      {
        error: internalErrorMessage || ERROR_MESSAGES.INTERNAL_SERVER_ERROR,
      },
      { status: 500 },
    ),
    requestId,
  );
}

export function createRouteHandler<
  const TRole extends ApiRole = "public",
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
>(
  options: CreateRouteOptions<TBodySchema, TQuerySchema, TParamsSchema>,
  handler: (
    context: RouteHandlerContext<
      InferSchema<TBodySchema>,
      InferSchema<TQuerySchema>,
      InferSchema<TParamsSchema> extends undefined
        ? Record<string, string>
        : InferSchema<TParamsSchema>,
      SessionForRole<TRole>
    >,
  ) => MaybePromise<Response>,
) {
  const role = (options.role ?? "public") as TRole;

  return async (request: NextRequest, context: RouteContextInput = {}) => {
    const requestId =
      request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

    try {
      if (isCrossSiteChange(request)) {
        (await loadLogger()).warn(
          { origin: request.headers.get("origin"), requestId },
          "[API] Refused a change from an origin other than NEXTAUTH_URL",
        );
        return withRequestId(
          NextResponse.json(
            { error: "Access denied.", code: "ACCESS_DENIED" },
            { status: 403 },
          ),
          requestId,
        );
      }

      const apiKey = options.permission ? await loadApiKey(request) : null;
      if (
        apiKey &&
        options.permission &&
        !apiKey.permissions.includes("*") &&
        !apiKey.permissions.includes(options.permission)
      ) {
        return withRequestId(
          NextResponse.json(
            { error: "API key does not have the required permission." },
            { status: 403 },
          ),
          requestId,
        );
      }

      let session: Session | null = null;
      if (apiKey && (role === "editor" || role === "admin")) {
        session = apiKeySession(apiKey, role);
      } else if (role !== "public" || options.includeSession) {
        session = await (await loadAuth())();
      }

      // A session that has not passed 2FA yet must not reach app data. Public
      // routes simply treat it as anonymous; the rest get a hard 403.
      if (isPending2FA(session) && !options.allowPending2FA) {
        if (role === "public") {
          session = null;
        } else {
          return withRequestId(
            NextResponse.json(
              { error: "2FA verification required" },
              { status: 403 },
            ),
            requestId,
          );
        }
      }

      if (role !== "public" && !session?.user) {
        return withRequestId(
          NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
          requestId,
        );
      }

      if (!isAuthorized(role, session)) {
        return withRequestId(
          NextResponse.json(
            { error: "Access denied.", code: "ACCESS_DENIED" },
            { status: 403 },
          ),
          requestId,
        );
      }

      if (options.requireEmail && !session?.user?.email) {
        return withRequestId(
          NextResponse.json(
            { error: "User email is required." },
            { status: 400 },
          ),
          requestId,
        );
      }

      const rateLimitType = options.rateLimit ?? false;

      if (rateLimitType) {
        const { checkRateLimit, createRateLimitResponse } =
          await loadRateLimitHelpers();
        const ratelimitResult = await checkRateLimit(request, rateLimitType);
        if (!ratelimitResult.success) {
          return withRequestId(
            NextResponse.json(
              {
                error: ERROR_MESSAGES.RATE_LIMIT_EXCEEDED,
                code: "RATE_LIMITED",
              },
              {
                status: 429,
                headers: createRateLimitResponse(ratelimitResult).headers,
              },
            ),
            requestId,
          );
        }
      }

      const [params, rawBody] = await Promise.all([
        resolveParams<Record<string, string>>(context.params),
        options.bodySchema
          ? parseJsonBody(request)
          : Promise.resolve(undefined),
      ]);

      const parsedContext = {
        request,
        session: session as SessionForRole<TRole>,
        body: parseWithSchema(
          options.bodySchema,
          rawBody,
          "Invalid request body.",
        ),
        query: parseWithSchema(
          options.querySchema,
          Object.fromEntries(request.nextUrl.searchParams),
          "Invalid query parameters.",
        ),
        params:
          parseWithSchema(
            options.paramsSchema,
            params,
            "Invalid route parameters.",
          ) ?? params,
        requestId,
      } as RouteHandlerContext<
        InferSchema<TBodySchema>,
        InferSchema<TQuerySchema>,
        InferSchema<TParamsSchema> extends undefined
          ? Record<string, string>
          : InferSchema<TParamsSchema>,
        SessionForRole<TRole>
      >;

      const response = await handler(parsedContext);
      return withRequestId(response, requestId);
    } catch (error) {
      return await handleRouteError(
        request,
        requestId,
        error,
        options.internalErrorMessage,
      );
    }
  };
}

export function createPublicRoute<
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
>(
  handler: Parameters<
    typeof createRouteHandler<
      "public",
      TBodySchema,
      TQuerySchema,
      TParamsSchema
    >
  >[1],
  options: Omit<
    CreateRouteOptions<TBodySchema, TQuerySchema, TParamsSchema>,
    "role"
  > = {},
) {
  return createRouteHandler<"public", TBodySchema, TQuerySchema, TParamsSchema>(
    {
      ...options,
      role: "public",
    },
    handler,
  );
}

export function createUserRoute<
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
>(
  handler: Parameters<
    typeof createRouteHandler<"user", TBodySchema, TQuerySchema, TParamsSchema>
  >[1],
  options: Omit<
    CreateRouteOptions<TBodySchema, TQuerySchema, TParamsSchema>,
    "role"
  > = {},
) {
  return createRouteHandler<"user", TBodySchema, TQuerySchema, TParamsSchema>(
    {
      ...options,
      role: "user",
    },
    handler,
  );
}

export function createEditorRoute<
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
>(
  handler: Parameters<
    typeof createRouteHandler<
      "editor",
      TBodySchema,
      TQuerySchema,
      TParamsSchema
    >
  >[1],
  options: Omit<
    CreateRouteOptions<TBodySchema, TQuerySchema, TParamsSchema>,
    "role" | "permission"
  > & { permission?: string } = {},
) {
  return createRouteHandler<"editor", TBodySchema, TQuerySchema, TParamsSchema>(
    {
      ...options,
      role: "editor",
      permission: options.permission ?? "files:write",
    },
    handler,
  );
}

export function createAdminRoute<
  TBodySchema extends ZodSchema | undefined = undefined,
  TQuerySchema extends ZodSchema | undefined = undefined,
  TParamsSchema extends ZodSchema | undefined = undefined,
>(
  handler: Parameters<
    typeof createRouteHandler<"admin", TBodySchema, TQuerySchema, TParamsSchema>
  >[1],
  options: Omit<
    CreateRouteOptions<TBodySchema, TQuerySchema, TParamsSchema>,
    "role" | "permission"
  > = {},
) {
  return createRouteHandler<"admin", TBodySchema, TQuerySchema, TParamsSchema>(
    {
      ...options,
      role: "admin",
      permission: "admin:write",
    },
    handler,
  );
}

export function createCronRoute<
  TQuerySchema extends ZodSchema | undefined = undefined,
>(
  handler: (
    context: RouteHandlerContext<
      undefined,
      InferSchema<TQuerySchema>,
      Record<string, string>,
      null
    >,
  ) => MaybePromise<Response>,
  options: Omit<
    CreateRouteOptions<undefined, TQuerySchema, undefined>,
    "role" | "includeSession" | "rateLimit"
  > = {},
) {
  return createPublicRoute<undefined, TQuerySchema>(
    async (context) => {
      const cronSecret = (process.env.CRON_SECRET || "").trim();
      if (!cronSecret) {
        throw new ApiRouteError(503, "CRON_SECRET is not configured");
      }

      const authHeader = context.request.headers.get("authorization") || "";
      const token = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";

      if (!token || !constantTimeEqual(token, cronSecret)) {
        throw new ApiRouteError(401, "Unauthorized");
      }

      return await handler({
        ...context,
        session: null,
      });
    },
    {
      ...options,
      includeSession: false,
      rateLimit: false,
    },
  );
}
