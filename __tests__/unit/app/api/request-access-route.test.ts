import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const {
  mockUpsert,
  mockKvSMembers,
  mockKvIncr,
  mockSendMail,
  mockLogActivity,
} = vi.hoisted(() => ({
  mockUpsert: vi.fn(),
  mockKvSMembers: vi.fn(),
  mockKvIncr: vi.fn(),
  mockSendMail: vi.fn(),
  mockLogActivity: vi.fn(),
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    smembers: mockKvSMembers,
    incr: mockKvIncr,
    expire: vi.fn().mockResolvedValue(1),
  },
}));

vi.mock("@/lib/db", () => ({
  db: { accessRequest: { upsert: mockUpsert } },
}));

vi.mock("@/lib/mailer", () => ({
  sendMail: mockSendMail,
}));

vi.mock("@/lib/activityLogger", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/api-middleware", () => ({
  createUserRoute: (
    handler: (context: {
      request: NextRequest;
      body?: { folderId: string; folderName: string };
      session?: {
        user?: { email?: string; name?: string; isGuest?: boolean };
      };
    }) => Promise<Response>,
    options?: {
      bodySchema?: {
        safeParse: (value: unknown) => {
          success: boolean;
          data?: unknown;
          error?: { issues: unknown[] };
        };
      };
    },
  ) => {
    return async (request: NextRequest) => {
      let body: { folderId: string; folderName: string } | undefined;
      if (options?.bodySchema) {
        try {
          const rawBody = await request.json();
          const parsedBody = options.bodySchema.safeParse(rawBody);
          if (!parsedBody.success) {
            return NextResponse.json(
              {
                error: "Invalid request body.",
                details: parsedBody.error?.issues ?? [],
              },
              { status: 400 },
            );
          }
          body = parsedBody.data as { folderId: string; folderName: string };
        } catch {
          return NextResponse.json(
            { error: "Invalid request body.", details: [] },
            { status: 400 },
          );
        }
      }
      return await handler({
        request,
        body,
        session: {
          user: {
            email: "user@test.com",
            name: "Test User",
            isGuest: false,
          },
        },
      });
    };
  },
}));

import { POST } from "@/app/api/request-access/route";

function createRequest(body?: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/request-access", {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe("app/api/request-access route", () => {
  beforeEach(() => {
    process.env.ADMIN_EMAILS = "";
    mockKvIncr.mockResolvedValue(1);
    vi.clearAllMocks();
    mockUpsert.mockResolvedValue({});
    mockKvSMembers.mockResolvedValue(["admin@example.com"]);
    mockSendMail.mockResolvedValue(undefined);
    mockLogActivity.mockResolvedValue(undefined);
  });

  it("returns 400 when body is invalid (missing folderId)", async () => {
    const response = await POST(createRequest({}));
    expect(response.status).toBe(400);
  });

  it("returns 400 when body is invalid (missing folderName)", async () => {
    const response = await POST(createRequest({ folderId: "folder1" }));
    expect(response.status).toBe(400);
  });

  it("creates access request and sends email notification", async () => {
    process.env.ADMIN_EMAILS = "owner@example.com";
    const response = await POST(
      createRequest({
        folderId: "folder1",
        folderName: "Restricted Docs",
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Access request sent to the admins.",
    });
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ folderId: "folder1" }),
      }),
    );
    expect(mockKvSMembers).toHaveBeenCalledWith("zee-index:admins");
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["owner@example.com", "admin@example.com"],
        subject: expect.stringContaining("Restricted Docs"),
      }),
    );
    expect(mockLogActivity).toHaveBeenCalledWith(
      "ACCESS_REQUESTED",
      expect.objectContaining({ itemId: "folder1" }),
    );
  });

  it("creates access request without email when no admins configured", async () => {
    mockKvSMembers.mockResolvedValue([]);

    const response = await POST(
      createRequest({
        folderId: "folder1",
        folderName: "Restricted Docs",
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      message: "Access request sent to the admins.",
    });
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it("returns 500 when the request cannot be stored", async () => {
    mockUpsert.mockRejectedValue(new Error("database down"));

    const response = await POST(
      createRequest({
        folderId: "folder1",
        folderName: "Restricted Docs",
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Failed to process the request.",
    });
  });

  it("sends the admin e-mail once per user and folder per hour", async () => {
    mockKvSMembers.mockResolvedValue(["admin@example.com"]);
    mockKvIncr.mockResolvedValue(2);

    const response = await POST(
      new NextRequest("http://localhost:3000/api/request-access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ folderId: "folder-1", folderName: "Docs" }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mockSendMail).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});
