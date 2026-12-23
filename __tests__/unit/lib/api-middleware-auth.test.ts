import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import type { Session } from "next-auth";
import {
  createAdminRoute,
  createEditorRoute,
  createPublicRoute,
  createUserRoute,
  isAuthorized,
} from "@/lib/api-middleware";

const { mockAuth, mockValidateApiKey } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockValidateApiKey: vi.fn(),
}));

vi.mock("@/lib/api-key", () => ({ validateApiKey: mockValidateApiKey }));

vi.mock("@/auth", () => ({
  auth: mockAuth,
}));

function makeSession(
  overrides: Partial<Session["user"]> & { role?: Session["user"]["role"] },
): Session {
  return {
    expires: new Date(Date.now() + 60_000).toISOString(),
    user: {
      email: "user@example.com",
      name: "User",
      role: "USER",
      isGuest: false,
      ...overrides,
    },
  };
}

function makeRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`);
}

function pendingSession(): Session {
  return makeSession({ role: "ADMIN", twoFactorRequired: true });
}

describe("isAuthorized", () => {
  it("allows public without session", () => {
    expect(isAuthorized("public", null)).toBe(true);
  });

  it("rejects missing session for user/editor/admin", () => {
    expect(isAuthorized("user", null)).toBe(false);
    expect(isAuthorized("editor", null)).toBe(false);
    expect(isAuthorized("admin", null)).toBe(false);
  });

  it("rejects guest sessions for user routes", () => {
    const guestByFlag = makeSession({ role: "GUEST", isGuest: true });
    const guestByRole = makeSession({ role: "GUEST", isGuest: false });
    expect(isAuthorized("user", guestByFlag)).toBe(false);
    expect(isAuthorized("user", guestByRole)).toBe(false);
    expect(isAuthorized("editor", guestByFlag)).toBe(false);
    expect(isAuthorized("admin", guestByFlag)).toBe(false);
  });

  it("allows regular users on user routes", () => {
    expect(isAuthorized("user", makeSession({ role: "USER" }))).toBe(true);
    expect(isAuthorized("user", makeSession({ role: "EDITOR" }))).toBe(true);
    expect(isAuthorized("user", makeSession({ role: "ADMIN" }))).toBe(true);
  });

  it("enforces editor and admin roles", () => {
    expect(isAuthorized("editor", makeSession({ role: "USER" }))).toBe(false);
    expect(isAuthorized("editor", makeSession({ role: "EDITOR" }))).toBe(true);
    expect(isAuthorized("editor", makeSession({ role: "ADMIN" }))).toBe(true);
    expect(isAuthorized("admin", makeSession({ role: "EDITOR" }))).toBe(false);
    expect(isAuthorized("admin", makeSession({ role: "ADMIN" }))).toBe(true);
  });
});

describe("createRouteHandler 2FA", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(null);
  });

  it("returns 403 for admin route when 2FA is pending", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    const response = await createAdminRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/admin/users"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "2FA verification required",
    });
  });

  it("returns 403 for user route when 2FA is pending", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    const response = await createUserRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/auth/me"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "2FA verification required",
    });
  });

  it("returns 403 for editor route when 2FA is pending", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    const response = await createEditorRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/files/upload"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "2FA verification required",
    });
  });

  it("carries the request id on the 2FA rejection", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    const request = makeRequest("/api/admin/users");
    request.headers.set("x-request-id", "req-2fa");

    const response = await createAdminRoute(async () =>
      NextResponse.json({ ok: true }),
    )(request);

    expect(response.headers.get("X-Request-Id")).toBe("req-2fa");
  });

  it("passes session=null to public routes when 2FA is pending", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    let received: Session | null | undefined;
    const response = await createPublicRoute(
      async ({ session }) => {
        received = session;
        return NextResponse.json({ ok: true });
      },
      { includeSession: true },
    )(makeRequest("/api/config/public"));

    expect(response.status).toBe(200);
    expect(received).toBeNull();
  });

  it("allows pending session when allowPending2FA is set", async () => {
    mockAuth.mockResolvedValue(pendingSession());

    const response = await createUserRoute(
      async ({ session }) => NextResponse.json({ email: session.user.email }),
      { allowPending2FA: true },
    )(makeRequest("/api/auth/2fa/verify-login"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: "user@example.com" });
  });

  it("lets a verified session through", async () => {
    mockAuth.mockResolvedValue(
      makeSession({ role: "ADMIN", twoFactorRequired: false }),
    );

    const response = await createAdminRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/admin/users"));

    expect(response.status).toBe(200);
  });

  it("still rejects unauthenticated non-public routes with 401", async () => {
    const response = await createUserRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/auth/me"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });

  it("does not load a session for public routes without includeSession", async () => {
    const response = await createPublicRoute(async () =>
      NextResponse.json({ ok: true }),
    )(makeRequest("/api/health"));

    expect(response.status).toBe(200);
    expect(mockAuth).not.toHaveBeenCalled();
  });
});

describe("createRouteHandler API keys", () => {
  const rawKey = "a".repeat(64);
  const ok = async () => NextResponse.json({ ok: true });

  function keyRequest() {
    return new NextRequest("http://localhost:3000/api/files/rename", {
      headers: {
        authorization: `Bearer ${rawKey}`,
        "x-auth-method": "api-key",
        // Never trusted: the permissions come from the key itself.
        "x-api-key-permissions": "*",
      },
    });
  }

  function withPermissions(...permissions: string[]) {
    mockValidateApiKey.mockResolvedValue({ id: "k1", name: "CI", permissions });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue(null);
  });

  it("accepts a key with the permission the route declares", async () => {
    withPermissions("files:write");

    const response = await createEditorRoute(async ({ session }) =>
      NextResponse.json(session.user),
    )(keyRequest());

    expect(response.status).toBe(200);
    // Never ADMIN here: folder restrictions must still apply to the key.
    expect(await response.json()).toEqual({
      name: "CI",
      role: "EDITOR",
      isGuest: false,
    });
    expect(mockValidateApiKey).toHaveBeenCalledWith(rawKey);
  });

  it("rejects a key without the permission", async () => {
    withPermissions("files:read", "files:write");

    expect((await createAdminRoute(ok)(keyRequest())).status).toBe(403);
    withPermissions("files:read");
    expect((await createEditorRoute(ok)(keyRequest())).status).toBe(403);
  });

  it("allows full-access keys on admin routes", async () => {
    withPermissions("*");

    expect((await createAdminRoute(ok)(keyRequest())).status).toBe(200);
  });

  it("rejects keys on session routes that declare no permission", async () => {
    withPermissions("*");

    expect((await createUserRoute(ok)(keyRequest())).status).toBe(401);
  });

  it("does not trust the headers when the key itself is invalid", async () => {
    mockValidateApiKey.mockResolvedValue(null);

    expect((await createAdminRoute(ok)(keyRequest())).status).toBe(401);
  });
});

describe("changes sent from another site", () => {
  const route = createPublicRoute(async () => NextResponse.json({ ok: true }));
  const send = async (method: string, headers: Record<string, string>) =>
    (
      await route(
        new NextRequest("http://localhost:3000/api/x", { method, headers }),
      )
    ).status;

  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "https://files.example.com/");
    return () => vi.unstubAllEnvs();
  });

  it("refuses them", async () => {
    const origin = "https://other.example.com";
    expect(await send("POST", { origin })).toBe(403);
    expect(await send("DELETE", { origin })).toBe(403);
    expect(await send("POST", { origin: "null" })).toBe(403);
  });

  it("lets the app, scripts, API keys and reads through", async () => {
    const origin = "https://other.example.com";
    expect(await send("POST", { origin: "https://files.example.com" })).toBe(
      200,
    );
    expect(await send("POST", {})).toBe(200);
    expect(await send("GET", { origin })).toBe(200);
    expect(await send("POST", { origin, "x-auth-method": "api-key" })).toBe(
      200,
    );
  });
});
