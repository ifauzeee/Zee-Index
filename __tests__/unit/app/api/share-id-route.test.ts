import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockShareLinkFindUnique, mockShareLinkUpdate } = vi.hoisted(() => ({
  mockShareLinkFindUnique: vi.fn(),
  mockShareLinkUpdate: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (
    handler: (ctx: any) => Promise<Response>,
    options?: { bodySchema?: { safeParse: (v: unknown) => any } },
  ) => {
    return async (request: NextRequest) => {
      let body = {};
      if (options?.bodySchema) {
        const raw = await request.json();
        const parsed = options.bodySchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json({ error: "Invalid request." }, { status: 400 });
        }
        body = parsed.data;
      }
      return handler({
        request,
        body,
        params: { id: "test-share-id" },
        session: { user: { email: "admin@test.com" } },
      });
    };
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    shareLink: {
      findUnique: mockShareLinkFindUnique,
      update: mockShareLinkUpdate,
    },
  },
}));

import { PATCH } from "@/app/api/share/[id]/route";

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/share/test-share-id", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("app/api/share/[id] route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShareLinkFindUnique.mockResolvedValue({
      id: "test-share-id",
      path: "/folder/file",
      token: "token",
      jti: "test-jti",
      expiresAt: new Date("2030-01-01"),
      loginRequired: false,
      itemName: "Test File",
      isCollection: false,
      maxUses: null,
      preventDownload: false,
      hasWatermark: false,
      watermarkText: null,
    });
    mockShareLinkUpdate.mockResolvedValue({
      id: "test-share-id",
      path: "/folder/file",
      token: "token",
      jti: "test-jti",
      expiresAt: new Date("2030-01-01"),
      loginRequired: true,
      itemName: "Test File",
      isCollection: false,
      maxUses: 10,
      preventDownload: true,
      hasWatermark: false,
      watermarkText: null,
    });
  });

  it("updates share link settings", async () => {
    const response = await PATCH(
      makeRequest({
        loginRequired: true,
        maxUses: 10,
        preventDownload: true,
      }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(data.updatedShareLink.loginRequired).toBe(true);
  });

  it("returns 404 when share not found", async () => {
    mockShareLinkFindUnique.mockResolvedValue(null);

    const response = await PATCH(makeRequest({ loginRequired: true }));

    expect(response.status).toBe(404);
    const data = await response.json();
    expect(data.error).toContain("tidak ditemukan");
  });

  it.each([-1, 0, 1.5])("rejects maxUses %s", async (maxUses) => {
    expect((await PATCH(makeRequest({ maxUses }))).status).toBe(400);
  });

  it("rejects an expiry more than a year away", async () => {
    const expiresAt = new Date(Date.now() + 400 * 86_400_000).toISOString();
    expect((await PATCH(makeRequest({ expiresAt }))).status).toBe(400);
  });

  it("returns 500 on error", async () => {
    mockShareLinkFindUnique.mockRejectedValue(new Error("DB error"));

    const response = await PATCH(makeRequest({ loginRequired: true }));

    expect(response.status).toBe(500);
  });
});
