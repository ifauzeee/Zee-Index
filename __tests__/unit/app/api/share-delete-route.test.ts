import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockShareLinkDelete } = vi.hoisted(() => ({
  mockShareLinkDelete: vi.fn(),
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
  db: { shareLink: { deleteMany: mockShareLinkDelete } },
}));

import { POST } from "@/app/api/share/delete/route";

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/share/delete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("app/api/share/delete route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShareLinkDelete.mockResolvedValue({ id: "share-id" });
  });

  it("reports a database failure instead of success", async () => {
    mockShareLinkDelete.mockRejectedValue(new Error("db down"));

    const response = await POST(
      makeRequest({
        id: "share-id",
        jti: "jti-1",
      }),
    );

    expect(response.status).toBe(500);
  });

  it("deletes a share link", async () => {
    const response = await POST(
      makeRequest({
        id: "share-1",
        jti: "share-jti",
      }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(mockShareLinkDelete).toHaveBeenCalledWith({
      where: { jti: "share-jti" },
    });
  });
});
