import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetAccessToken,
  mockIsAccessRestricted,
  mockDbFindMany,
  mockIsPrivateFolder,
  mockKvGet,
  mockKvSet,
  mockJwtVerify,
  mockShareGrantTokens,
} = vi.hoisted(() => ({
  mockGetAccessToken: vi.fn(),
  mockIsAccessRestricted: vi.fn(),
  mockDbFindMany: vi.fn(),
  mockIsPrivateFolder: vi.fn(),
  mockKvGet: vi.fn(),
  mockKvSet: vi.fn(),
  mockJwtVerify: vi.fn(),
  mockShareGrantTokens: vi.fn(),
}));

vi.mock("@/lib/drive", () => ({
  getAccessToken: mockGetAccessToken,
}));

vi.mock("@/lib/securityUtils", () => ({
  isAccessRestricted: mockIsAccessRestricted,
}));

vi.mock("@/lib/db", () => ({
  db: {
    protectedFolder: {
      findMany: mockDbFindMany,
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  collectAccessTokens: vi.fn().mockResolvedValue([]),
  validateShareToken: vi.fn().mockResolvedValue(true),
  isPrivateFolder: mockIsPrivateFolder,
}));

vi.mock("@/lib/share-grant", () => ({
  shareGrantTokens: mockShareGrantTokens,
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
    set: mockKvSet,
  },
}));

vi.mock("jose", () => ({
  jwtVerify: mockJwtVerify,
}));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute: (
    handler: (context: {
      request: NextRequest;
      session?: { user?: { role?: string; email?: string } };
    }) => Promise<Response>,
  ) => {
    return async (request: NextRequest) => {
      return await handler({
        request,
        session: { user: { role: "USER", email: "user@test.com" } },
      });
    };
  },
}));

import { GET } from "@/app/api/search/route";
import { logger } from "@/lib/logger";

function createRequest(
  searchParams: Record<string, string>,
  options?: { authHeader?: string },
) {
  const params = new URLSearchParams(searchParams).toString();
  const headers: Record<string, string> = {};
  if (options?.authHeader) {
    headers["authorization"] = options.authHeader;
  }
  return new NextRequest(`http://localhost:3000/api/search?${params}`, {
    headers,
  });
}

function createDriveResponse(files: Record<string, unknown>[]) {
  return {
    ok: true,
    json: () => Promise.resolve({ files }),
  };
}

describe("app/api/search route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHARE_SECRET_KEY = "test-share-secret";
    mockGetAccessToken.mockResolvedValue("mock-access-token");
    mockIsAccessRestricted.mockResolvedValue(false);
    mockDbFindMany.mockResolvedValue([]);
    mockIsPrivateFolder.mockReturnValue(false);
    mockKvGet.mockResolvedValue(null);
    mockKvSet.mockResolvedValue(undefined);
    mockShareGrantTokens.mockResolvedValue([]);

    const mockFetch = vi.fn().mockResolvedValue(
      createDriveResponse([
        {
          id: "file1",
          name: "document.pdf",
          mimeType: "application/pdf",
          size: "1024",
          modifiedTime: "2024-01-01T00:00:00Z",
        },
      ]),
    );
    vi.stubGlobal("fetch", mockFetch);
  });

  it("returns 400 when no search criteria provided", async () => {
    const response = await GET(createRequest({}));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Search criteria is required.",
    });
  });

  it("returns 400 when folderId format is invalid", async () => {
    const response = await GET(
      createRequest({ q: "test", folderId: "<script>" }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid folderId format.",
    });
  });

  it("returns 400 when folderId exceeds max length", async () => {
    const response = await GET(
      createRequest({ q: "test", folderId: "a".repeat(101) }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid folderId format.",
    });
  });

  it("returns cached results when available", async () => {
    const cachedResult = {
      files: [{ id: "cached-file", name: "cached.pdf" }],
    };
    mockKvGet.mockResolvedValue(cachedResult);

    const response = await GET(createRequest({ q: "cached" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(cachedResult);
    expect(mockGetAccessToken).not.toHaveBeenCalled();
  });

  it("keys cached results by the search cache version", async () => {
    mockKvGet.mockImplementation((key: string) =>
      Promise.resolve(key === "search:cache-version" ? 3 : null),
    );

    await GET(createRequest({ q: "versioned" }));

    expect(mockKvSet).toHaveBeenCalledWith(
      expect.stringMatching(/^search:v3:/),
      expect.anything(),
      expect.objectContaining({ ex: 3600 }),
    );
  });

  it("searches by name and returns files", async () => {
    const response = await GET(createRequest({ q: "document" }));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files).toHaveLength(1);
    expect(data.files[0].name).toBe("document.pdf");
  });

  it("bypasses the Next fetch cache because results are cached in KV", async () => {
    await GET(createRequest({ q: "document" }));

    const fetchOptions = (fetch as unknown as { mock: { calls: unknown[][] } })
      .mock.calls[0][1] as RequestInit & { next?: unknown };
    expect(fetchOptions.cache).toBe("no-store");
    expect(fetchOptions.next).toBeUndefined();
  });

  it("follows Drive nextPageToken to return more than one page", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            files: [
              { id: "page-1", name: "one.pdf", mimeType: "application/pdf" },
            ],
            nextPageToken: "page-2",
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            files: [
              { id: "page-2", name: "two.pdf", mimeType: "application/pdf" },
            ],
          }),
      });
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "many" }));

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files.map((file: { id: string }) => file.id)).toEqual([
      "page-1",
      "page-2",
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(mockFetch.mock.calls[1][0] as string);
    expect(secondUrl.searchParams.get("pageToken")).toBe("page-2");
  });

  it("searches by fullText when searchType is fullText", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        createDriveResponse([
          { id: "file1", name: "notes.txt", mimeType: "text/plain" },
        ]),
      );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(
      createRequest({ q: "meeting notes", searchType: "fullText" }),
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files).toHaveLength(1);
  });

  it("filters by mimeType", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        createDriveResponse([
          { id: "img1", name: "photo.jpg", mimeType: "image/jpeg" },
        ]),
      );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(
      createRequest({ q: "photo", mimeType: "image" }),
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files).toHaveLength(1);
  });

  it("filters by modifiedTime=today", async () => {
    const mockFetch = vi.fn().mockResolvedValue(createDriveResponse([]));
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(
      createRequest({ q: "recent", modifiedTime: "today" }),
    );
    expect(response.status).toBe(200);
  });

  it("escapes single quotes in the Drive query term", async () => {
    const mockFetch = vi.fn().mockResolvedValue(createDriveResponse([]));
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "it's" }));

    expect(response.status).toBe(200);
    const calledUrl = new URL(mockFetch.mock.calls[0][0] as string);
    // The Drive API escapes its string delimiter with a backslash, so the
    // value must contain a backslash before the closing quote.
    expect(calledUrl.searchParams.get("q")).toBe(
      "trashed=false and name contains 'it\\'s'",
    );
  });

  it("returns 400 when minSize is not a number", async () => {
    const response = await GET(createRequest({ q: "large", minSize: "abc" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid minSize.",
    });
  });

  it("returns 400 when minSize is negative", async () => {
    const response = await GET(createRequest({ q: "large", minSize: "-1" }));

    expect(response.status).toBe(400);
  });

  it("filters by minSize on the results, not in the Drive query", async () => {
    const file = { name: "f", mimeType: "video/mp4" };
    const mockFetch = vi.fn().mockResolvedValue(
      createDriveResponse([
        { ...file, id: "small", size: String(9 * 1024 * 1024) },
        { ...file, id: "large", size: String(10 * 1024 * 1024) },
        { ...file, id: "no-size" },
      ]),
    );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "large", minSize: "10" }));

    const { files } = await response.json();
    expect(files.map((f: { id: string }) => f.id)).toEqual(["large"]);
    // Drive rejects queries that use an unknown term such as size.
    const query = new URL(mockFetch.mock.calls[0][0]).searchParams.get("q");
    expect(query).not.toContain("size");
  });

  it("filters out restricted files for non-admin users", async () => {
    mockIsAccessRestricted.mockImplementation((fileId: string) =>
      Promise.resolve(fileId === "restricted-file"),
    );

    const mockFetch = vi.fn().mockResolvedValue(
      createDriveResponse([
        {
          id: "restricted-file",
          name: "secret.pdf",
          mimeType: "application/pdf",
        },
        { id: "public-file", name: "public.pdf", mimeType: "application/pdf" },
      ]),
    );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "pdf" }));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files).toHaveLength(1);
    expect(data.files[0].id).toBe("public-file");
  });

  it("passes share-token grants to the access check", async () => {
    mockShareGrantTokens.mockResolvedValue(["share:protected-folder"]);
    mockIsAccessRestricted.mockImplementation(
      async (_fileId: string, allowedTokens: string[] = []) =>
        !allowedTokens.includes("share:protected-folder"),
    );

    const mockFetch = vi.fn().mockResolvedValue(
      createDriveResponse([
        {
          id: "shared-file",
          name: "shared.pdf",
          mimeType: "application/pdf",
        },
      ]),
    );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(
      createRequest({ q: "shared", share_token: "valid-share" }),
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.files).toHaveLength(1);
    expect(data.files[0].id).toBe("shared-file");
    expect(mockShareGrantTokens).toHaveBeenCalledWith(
      "valid-share",
      expect.objectContaining({
        user: expect.objectContaining({ email: "user@test.com" }),
      }),
    );
  });

  it("marks protected folders", async () => {
    mockDbFindMany.mockResolvedValue([{ folderId: "protected-folder" }]);

    const mockFetch = vi.fn().mockResolvedValue(
      createDriveResponse([
        {
          id: "protected-folder",
          name: "Secure",
          mimeType: "application/vnd.google-apps.folder",
        },
        {
          id: "regular-folder",
          name: "Public",
          mimeType: "application/vnd.google-apps.folder",
        },
      ]),
    );
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "folder" }));
    expect(response.status).toBe(200);
    const data = await response.json();
    const protectedFolder = data.files.find(
      (f: { id: string }) => f.id === "protected-folder",
    );
    expect(protectedFolder.isProtected).toBe(true);
  });

  it("returns 500 when Google Drive API fails", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ error: { message: "API quota exceeded" } }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const response = await GET(createRequest({ q: "test" }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: "Failed to perform search.",
    });
    expect(logger.error).toHaveBeenCalled();
  });

  it("handles search without errors", async () => {
    const response = await GET(createRequest({ q: "search" }));
    expect(response.status).toBe(200);
  });
});
