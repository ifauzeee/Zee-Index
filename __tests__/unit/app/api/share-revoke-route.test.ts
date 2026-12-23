import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockUpdateMany } = vi.hoisted(() => ({
  mockUpdateMany: vi.fn(),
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
        session: { user: { email: "admin@test.com" } },
      });
    };
  },
}));

vi.mock("@/lib/db", () => ({
  db: { shareLink: { updateMany: mockUpdateMany } },
}));

import { POST } from "@/app/api/share/revoke/route";

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/share/revoke", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("app/api/share/revoke route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateMany.mockResolvedValue({ count: 1 });
  });

  it("revokes a share link in the database", async () => {
    const response = await POST(makeRequest({ jti: "share-jti" }));

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { jti: "share-jti" },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("returns 404 for an unknown link", async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });

    expect((await POST(makeRequest({ jti: "nope" }))).status).toBe(404);
  });

  it("returns 500 on error", async () => {
    mockUpdateMany.mockRejectedValue(new Error("DB error"));

    expect((await POST(makeRequest({ jti: "share-jti" }))).status).toBe(500);
  });
});
