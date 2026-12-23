import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

interface Drive {
  id: string;
  name: string;
  isProtected?: boolean;
}

const {
  drives,
  mockFindMany,
  mockBcryptHash,
  mockDbProtectedFolderUpsert,
  mockInvalidate,
} = vi.hoisted(() => ({
  drives: new Map<string, Drive>(),
  mockFindMany: vi.fn(),
  mockBcryptHash: vi.fn(),
  mockDbProtectedFolderUpsert: vi.fn(),
  mockInvalidate: vi.fn(),
}));

type RouteHandler = (ctx: {
  body?: unknown;
  request: NextRequest;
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
        return handler({ body: parsed.data, request });
      }
      return handler({ body: raw, request });
    };
  },
}));

vi.mock("@/lib/kv", () => ({ kv: { del: vi.fn() } }));

vi.mock("@/lib/securityUtils", () => ({
  invalidateProtectedFolderCache: mockInvalidate,
}));

vi.mock("bcryptjs", () => ({
  default: { hash: mockBcryptHash },
  hash: mockBcryptHash,
}));

vi.mock("@/lib/db", async () => {
  const { Prisma } = await import("@prisma/client");
  const tables = {
    manualDrive: {
      findMany: mockFindMany,
      create: async ({ data }: { data: Drive }) => {
        if (drives.has(data.id)) {
          throw new Prisma.PrismaClientKnownRequestError("duplicate", {
            code: "P2002",
            clientVersion: "test",
          });
        }
        drives.set(data.id, data);
      },
      deleteMany: async ({ where }: { where: { id: string } }) =>
        drives.delete(where.id),
    },
    protectedFolder: {
      upsert: mockDbProtectedFolderUpsert,
      deleteMany: vi.fn(),
    },
  };
  return {
    db: {
      ...tables,
      $transaction: async (work: unknown) =>
        typeof work === "function" ? work(tables) : work,
    },
  };
});

import { GET, POST, DELETE } from "@/app/api/admin/manual-drives/route";

function makeRequest(method: string, body?: unknown) {
  return new NextRequest("http://localhost:3000/api/admin/manual-drives", {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  drives.clear();
  drives.set("existing", { id: "existing", name: "Existing" });
  mockFindMany.mockImplementation(async () => [...drives.values()]);
  mockBcryptHash.mockResolvedValue("$2a$10$hashed");
});

describe("app/api/admin/manual-drives", () => {
  it("lists the drives", async () => {
    const response = await GET(makeRequest("GET"));
    expect(await response.json()).toEqual([
      { id: "existing", name: "Existing" },
    ]);
  });

  it("keeps both drives when two admins add one at the same time", async () => {
    const responses = await Promise.all([
      POST(makeRequest("POST", { id: "one", name: "One" })),
      POST(makeRequest("POST", { id: "two", name: "Two" })),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect([...drives.keys()]).toEqual(["existing", "one", "two"]);
    expect(mockBcryptHash).not.toHaveBeenCalled();
  });

  it("locks a drive that gets a password", async () => {
    const response = await POST(
      makeRequest("POST", {
        id: "locked",
        name: "Locked",
        password: "secret123",
      }),
    );

    expect(response.status).toBe(200);
    expect(drives.get("locked")?.isProtected).toBe(true);
    expect(mockDbProtectedFolderUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { folderId: "locked", password: "$2a$10$hashed" },
      }),
    );
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });

  it("refuses a duplicate without changing its password", async () => {
    const response = await POST(
      makeRequest("POST", {
        id: "existing",
        name: "Again",
        password: "secret123",
      }),
    );

    expect(response.status).toBe(400);
    expect(drives.get("existing")?.name).toBe("Existing");
    expect(mockDbProtectedFolderUpsert).not.toHaveBeenCalled();
  });

  it("removes a drive", async () => {
    const response = await DELETE(makeRequest("DELETE", { id: "existing" }));

    expect(await response.json()).toEqual({ success: true, drives: [] });
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
  });

  it("answers 500 when the database fails", async () => {
    mockFindMany.mockRejectedValue(new Error("database down"));

    const responses = await Promise.all([
      GET(makeRequest("GET")),
      POST(makeRequest("POST", { id: "new", name: "New" })),
      DELETE(makeRequest("DELETE", { id: "existing" })),
    ]);

    expect(responses.map((response) => response.status)).toEqual([
      500, 500, 500,
    ]);
  });
});
