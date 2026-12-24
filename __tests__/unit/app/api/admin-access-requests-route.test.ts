import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const {
  mockFolderAccessUpsert,
  mockFindMany,
  mockKvSadd,
  mockDeleteMany,
  mockLogActivity,
  mockInvalidateSearchCache,
  mockMemoryCacheDelete,
} = vi.hoisted(() => ({
  mockFolderAccessUpsert: vi.fn(),
  mockFindMany: vi.fn(),
  mockKvSadd: vi.fn(),
  mockDeleteMany: vi.fn(),
  mockLogActivity: vi.fn(),
  mockInvalidateSearchCache: vi.fn(),
  mockMemoryCacheDelete: vi.fn(),
}));

type RouteHandler = (ctx: {
  body?: unknown;
  request: NextRequest;
  session?: { user?: { email?: string } };
}) => Promise<Response>;

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (
    handler: RouteHandler,
    opts?: { bodySchema?: unknown },
  ) => {
    return async (request: NextRequest) => {
      if (request.method === "GET") return handler({ request });
      const raw = await request.json().catch(() => undefined);
      if (opts?.bodySchema && raw) {
        const parsed = (
          opts.bodySchema as {
            safeParse: (d: unknown) => { success: boolean; data?: unknown };
          }
        ).safeParse(raw);
        if (!parsed.success)
          return NextResponse.json({ error: "invalid" }, { status: 400 });
        return handler({
          body: parsed.data,
          request,
          session: { user: { email: "admin@example.com" } },
        });
      }
      return handler({
        body: raw,
        request,
        session: { user: { email: "admin@example.com" } },
      });
    };
  },
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    sadd: mockKvSadd,
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    folderAccess: { upsert: mockFolderAccessUpsert },
    accessRequest: { findMany: mockFindMany, deleteMany: mockDeleteMany },
  },
}));

vi.mock("@/lib/activityLogger", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/cache", () => ({
  invalidateSearchCache: mockInvalidateSearchCache,
}));

vi.mock("@/lib/memory-cache", () => ({
  memoryCache: {
    delete: mockMemoryCacheDelete,
  },
}));

import { GET, POST } from "@/app/api/admin/access-requests/route";

function makeRequest(method: string, body?: unknown) {
  return new NextRequest("http://localhost:3000/api/admin/access-requests", {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe("app/api/admin/access-requests GET", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindMany.mockResolvedValue([
      { folderId: "f1", email: "user@example.com", createdAt: new Date(200) },
      { folderId: "f2", email: "other@example.com", createdAt: new Date(100) },
    ]);
  });

  it("returns the requests with their time", async () => {
    const response = await GET(makeRequest("GET"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual([
      { folderId: "f1", email: "user@example.com", timestamp: 200 },
      { folderId: "f2", email: "other@example.com", timestamp: 100 },
    ]);
  });

  it("returns 500 on error", async () => {
    mockFindMany.mockRejectedValue(new Error("database error"));
    const response = await GET(makeRequest("GET"));
    expect(response.status).toBe(500);
  });
});

describe("app/api/admin/access-requests POST", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKvSadd.mockResolvedValue(1);
    mockDeleteMany.mockResolvedValue({ count: 1 });
    mockLogActivity.mockResolvedValue(undefined);
    mockInvalidateSearchCache.mockResolvedValue(undefined);
  });

  it("approves an access request", async () => {
    const response = await POST(
      makeRequest("POST", {
        action: "approve",
        requestData: {
          folderId: "f1",
          folderName: "Folder 1",
          email: "user@example.com",
          timestamp: 100,
        },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ success: true });
    expect(mockKvSadd).toHaveBeenCalled();
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { folderId: "f1", email: "user@example.com" },
    });
    expect(mockLogActivity).toHaveBeenCalled();
    // Not ADMIN_ADDED: that opens a critical incident.
    expect(mockLogActivity).toHaveBeenCalledWith(
      "USER_ACCESS_GRANTED",
      expect.anything(),
    );
  });

  it("clears the access and search caches when approving", async () => {
    const response = await POST(
      makeRequest("POST", {
        action: "approve",
        requestData: {
          folderId: " f1 ",
          folderName: "Folder 1",
          email: "User@Example.com",
          timestamp: 100,
        },
      }),
    );
    expect(response.status).toBe(200);
    // Postgres is what the panel lists and revokes from.
    expect(mockFolderAccessUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { folderId: "f1", email: "user@example.com" },
      }),
    );
    expect(mockKvSadd).toHaveBeenCalledWith(
      "folder:access:f1",
      "user@example.com",
    );
    expect(mockMemoryCacheDelete).toHaveBeenCalledWith(
      "auth:access:f1:user@example.com",
    );
    expect(mockInvalidateSearchCache).toHaveBeenCalled();
  });

  it("rejects an access request without granting access", async () => {
    const response = await POST(
      makeRequest("POST", {
        action: "reject",
        requestData: {
          folderId: "f1",
          email: "user@example.com",
          timestamp: 100,
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(mockFolderAccessUpsert).not.toHaveBeenCalled();
    expect(mockKvSadd).not.toHaveBeenCalled();
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { folderId: "f1", email: "user@example.com" },
    });
    expect(mockMemoryCacheDelete).not.toHaveBeenCalled();
    expect(mockInvalidateSearchCache).not.toHaveBeenCalled();
  });

  it("returns 500 on error", async () => {
    mockFolderAccessUpsert.mockRejectedValueOnce(new Error("database error"));
    const response = await POST(
      makeRequest("POST", {
        action: "approve",
        requestData: {
          folderId: "f1",
          email: "user@example.com",
          timestamp: 100,
        },
      }),
    );
    expect(response.status).toBe(500);
  });
});
