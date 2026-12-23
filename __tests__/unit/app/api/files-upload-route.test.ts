import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGetAccessToken, mockInvalidateFolderCache, mockLogActivity } =
  vi.hoisted(() => ({
    mockGetAccessToken: vi.fn(),
    mockInvalidateFolderCache: vi.fn(),
    mockLogActivity: vi.fn(),
  }));

const { mockCleanupIdleLocalUploads, mockSaveLocalChunk } = vi.hoisted(() => ({
  mockCleanupIdleLocalUploads: vi.fn(),
  mockSaveLocalChunk: vi.fn(),
}));

const { mockCanModifyAll } = vi.hoisted(() => ({
  mockCanModifyAll: vi.fn(),
}));

vi.mock("@/lib/editor-access", () => ({
  canModifyAll: mockCanModifyAll,
}));

vi.mock("@/lib/api-middleware", () => ({
  createEditorRoute: (handler: (ctx: any) => Promise<Response>) => {
    return async (request: NextRequest) =>
      handler({
        request,
        session: { user: { email: "editor@test.com" } },
        query: Object.fromEntries(request.nextUrl.searchParams),
      });
  },
}));

vi.mock("@/lib/drive", () => ({
  getAccessToken: mockGetAccessToken,
}));

vi.mock("@/lib/activityLogger", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/cache", () => ({
  invalidateFolderCache: mockInvalidateFolderCache,
}));

vi.mock("@/lib/storage/local", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/local")>();
  return {
    ...actual,
    cleanupIdleLocalUploads: mockCleanupIdleLocalUploads,
    saveLocalChunk: mockSaveLocalChunk,
  };
});

import { POST } from "@/app/api/files/upload/route";
import { LocalChunkRequestError } from "@/lib/storage/local";

function makeRequest(
  body: object | null,
  url = "http://localhost:3000/api/files/upload?type=init",
) {
  const req = new NextRequest(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (body) {
    Object.defineProperty(req, "json", {
      value: () => Promise.resolve(body),
    });
  }
  return req;
}

function makeLocalChunkRequest(body: string, contentRange: string) {
  const params = new URLSearchParams({
    type: "chunk",
    uploadUrl: "local-storage-upload://local-storage%3A%2Fdata/file.txt/id",
    parentId: "local-storage:/data",
  });

  return new NextRequest(
    `http://localhost:3000/api/files/upload?${params.toString()}`,
    {
      method: "POST",
      body,
      headers: { "Content-Range": contentRange },
    },
  );
}

function makeDriveChunkRequest(uploadUrl: string) {
  const params = new URLSearchParams({ type: "chunk", uploadUrl });
  return new NextRequest(`http://localhost:3000/api/files/upload?${params}`, {
    method: "POST",
    body: "abc",
    headers: { "Content-Range": "bytes 0-2/9" },
  });
}

describe("app/api/files/upload route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSaveLocalChunk.mockReset();
    mockCanModifyAll.mockResolvedValue(true);
    mockGetAccessToken.mockResolvedValue("test-access-token");
  });

  it("initializes a resumable upload", async () => {
    const googleUrl = "https://www.googleapis.com/upload/drive?upload_id=1";
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: new Map([["Location", googleUrl]]),
      })
      .mockResolvedValueOnce(new Response(null, { status: 308 }));

    const response = await POST(
      makeRequest({
        name: "test.txt",
        mimeType: "text/plain",
        parentId: "parent-123",
        size: 1024,
      }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    // The client only gets an opaque id; Google's address stays here.
    expect(data.uploadUrl).toMatch(/^drive-upload:\/\/[0-9a-f-]{36}$/);

    const chunk = await POST(makeDriveChunkRequest(data.uploadUrl));
    await expect(chunk.json()).resolves.toEqual({ status: "partial" });
    expect(vi.mocked(global.fetch).mock.calls[1][0]).toBe(googleUrl);
  });

  it("never forwards a chunk to an address the client chose", async () => {
    global.fetch = vi.fn();
    for (const url of [
      "https://www.googleapis.com/drive/v3/files/abc",
      "drive-upload://00000000-0000-0000-0000-000000000000",
    ]) {
      expect((await POST(makeDriveChunkRequest(url))).status).toBe(400);
    }
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid init body", async () => {
    const response = await POST(makeRequest({ name: "" }));

    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error).toContain("tidak valid");
  });

  it("handles local-storage upload init", async () => {
    mockCleanupIdleLocalUploads.mockResolvedValue(0);

    const response = await POST(
      makeRequest({
        name: "local.txt",
        mimeType: "text/plain",
        parentId: "local-storage:/data",
        size: 512,
      }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.uploadUrl).toContain("local-storage-upload://");
  });

  it("sweeps stale partial uploads when a local-storage upload starts", async () => {
    mockCleanupIdleLocalUploads.mockResolvedValue(0);

    await POST(
      makeRequest({
        name: "local.txt",
        mimeType: "text/plain",
        parentId: "local-storage:/data",
        size: 512,
      }),
    );

    expect(mockCleanupIdleLocalUploads).toHaveBeenCalledWith(
      24 * 60 * 60 * 1000,
    );
  });

  it("handles Google Drive upload failure", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
    });

    const response = await POST(
      makeRequest({
        name: "test.txt",
        mimeType: "text/plain",
        parentId: "parent-123",
        size: 1024,
      }),
    );

    expect(response.status).toBe(500);
  });

  it("returns 400 when a local chunk request is rejected", async () => {
    mockSaveLocalChunk.mockRejectedValue(
      new LocalChunkRequestError("Content-Range tidak valid"),
    );

    const response = await POST(makeLocalChunkRequest("abc", "bytes 0-2/3"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Content-Range tidak valid",
    });
  });

  it("keeps unexpected local chunk failures as 500", async () => {
    mockSaveLocalChunk.mockRejectedValue(new Error("disk penuh"));

    const response = await POST(makeLocalChunkRequest("abc", "bytes 0-2/3"));

    expect(response.status).toBe(500);
  });
});
