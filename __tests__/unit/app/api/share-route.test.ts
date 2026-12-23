import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockLogActivity, mockShareLinkCreate, mockSendMail, mockSign } =
  vi.hoisted(() => ({
    mockLogActivity: vi.fn(),
    mockShareLinkCreate: vi.fn(),
    mockSendMail: vi.fn(),
    mockSign: vi.fn(),
  }));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute: (
    handler: (context: {
      request: NextRequest;
      session: { user: { email: string; role: string } };
      body: unknown;
      query: unknown;
      params: Record<string, string>;
      requestId: string;
    }) => Promise<Response>,
    options?: {
      bodySchema?: {
        safeParse: (value: unknown) => {
          success: boolean;
          data?: unknown;
          error?: { issues: unknown[] };
        };
      };
      querySchema?: {
        safeParse: (value: unknown) => {
          success: boolean;
          data?: unknown;
          error?: { issues: unknown[] };
        };
      };
    },
  ) => {
    return async (request: NextRequest) => {
      let body: unknown;
      if (options?.bodySchema) {
        const rawBody = await request.json();
        const parsedBody = options.bodySchema.safeParse(rawBody);
        if (!parsedBody.success) {
          return Response.json(
            {
              error: "Invalid request body.",
              details: parsedBody.error?.issues ?? [],
            },
            { status: 400 },
          );
        }
        body = parsedBody.data;
      }

      let query: unknown;
      if (options?.querySchema) {
        const rawQuery = Object.fromEntries(request.nextUrl.searchParams);
        const parsedQuery = options.querySchema.safeParse(rawQuery);
        if (!parsedQuery.success) {
          return Response.json(
            {
              error: "Parameter query tidak valid.",
              details: parsedQuery.error?.issues ?? [],
            },
            { status: 400 },
          );
        }
        query = parsedQuery.data;
      }

      return handler({
        request,
        session: { user: { email: "admin@example.com", role: "ADMIN" } },
        body,
        query,
        params: {},
        requestId: "test-request-id",
      });
    };
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    shareLink: {
      create: mockShareLinkCreate,
    },
  },
}));

vi.mock("@/lib/activityLogger", () => ({ logActivity: mockLogActivity }));

vi.mock("@/lib/mailer", () => ({
  sendMail: mockSendMail,
}));

vi.mock("@/lib/utils", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/utils")>("@/lib/utils");
  return {
    ...actual,
    getBaseUrl: () => "http://localhost:3000",
  };
});

vi.mock("jose", () => ({
  SignJWT: class {
    setProtectedHeader() {
      return this;
    }

    setIssuedAt() {
      return this;
    }

    setExpirationTime() {
      return this;
    }

    setJti() {
      return this;
    }

    async sign() {
      return mockSign();
    }
  },
}));

import { POST } from "@/app/api/share/route";

function createPostRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("app/api/share POST", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHARE_SECRET_KEY =
      "test-share-secret-key-with-at-least-32-chars";
    process.env.ADMIN_EMAILS = "admin@example.com";
    mockSign.mockResolvedValue("signed-share-token");
    mockShareLinkCreate.mockResolvedValue({
      id: "share-id",
      path: "/folder/demo",
      token: "signed-share-token",
      jti: "share-id",
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
      loginRequired: false,
      itemName: "Demo File",
      isCollection: false,
      maxUses: null,
      preventDownload: false,
      hasWatermark: false,
      watermarkText: null,
    });
  });

  it("returns 400 for incomplete payloads", async () => {
    const response = await POST(
      createPostRequest({
        itemName: "Demo File",
        type: "timed",
      }),
    );

    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(payload.error).toBe("Invalid request body.");
  });

  it.each(["tomorrow", "0d", "366d", "9999w"])(
    "returns 400 for the duration %s",
    async (expiresIn) => {
      const response = await POST(
        createPostRequest({
          path: "/folder/demo",
          itemName: "Demo File",
          type: "timed",
          expiresIn,
        }),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "Invalid duration. Use a format like 1h, 7d or 30d, up to 365d.",
        code: "SHARE_INVALID_EXPIRY",
      });
    },
  );

  it("creates a share link and returns the share payload", async () => {
    const response = await POST(
      createPostRequest({
        path: "/folder/demo",
        itemName: "Demo File",
        type: "timed",
        expiresIn: "1h",
        loginRequired: false,
      }),
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.shareableUrl).toBe(
      "http://localhost:3000/folder/demo?share_token=signed-share-token",
    );
    expect(payload.token).toBe("signed-share-token");
    expect(payload.newShareLink.itemName).toBe("Demo File");
    expect(mockShareLinkCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          createdBy: "admin@example.com",
          itemName: "Demo File",
        }),
      }),
    );
    expect(mockSendMail).toHaveBeenCalled();
  });

  it("encodes the file id in direct download share URLs", async () => {
    const response = await POST(
      createPostRequest({
        path: "/folder/demo/file/local&id#1",
        itemName: "Demo File",
        type: "timed",
        expiresIn: "1h",
        directDownload: true,
      }),
    );
    expect(response.status).toBe(200);
    const payload = await response.json();
    const url = new URL(payload.shareableUrl);

    expect(url.pathname).toBe("/api/download");
    expect(url.searchParams.get("fileId")).toBe("local&id#1");
    expect(url.searchParams.get("share_token")).toBe("signed-share-token");
  });

  it("escapes the file name and path in the admin notification email", async () => {
    // File names come from Drive and can be chosen by an anonymous
    // file-request uploader, so they must not inject markup (Z2-17).
    await POST(
      createPostRequest({
        path: '/folder/demo"><img src=x>',
        itemName: "<script>alert(1)</script>.pdf",
        type: "timed",
        expiresIn: "1h",
        loginRequired: true,
      }),
    );

    const { html } = mockSendMail.mock.calls[0][0] as { html: string };
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;.pdf");
  });

  it("stores collection items with the link and logs the share", async () => {
    const items = [
      {
        id: "file-1",
        name: "File 1",
        mimeType: "text/plain",
        modifiedTime: "",
        createdTime: "",
        hasThumbnail: false,
        webViewLink: "",
        isFolder: false,
        trashed: false,
      },
    ];

    const response = await POST(
      createPostRequest({
        itemName: "Shared Collection",
        type: "session",
        expiresIn: "1h",
        items,
      }),
    );

    expect(response.status).toBe(200);
    expect(mockShareLinkCreate.mock.calls[0][0].data.items).toEqual(items);
    expect(mockLogActivity).toHaveBeenCalledWith(
      "SHARE_LINK_CREATED",
      expect.objectContaining({ userEmail: "admin@example.com" }),
    );
  });
});
