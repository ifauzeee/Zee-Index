import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockValidateDownloadRequest,
  mockPrepareGoogleDriveUrl,
  mockPrepareResponseHeaders,
  mockGetAccessToken,
  mockGetFileDetailsFromDrive,
  mockLogActivity,
  mockTrackBandwidth,
  mockKvGet,
  mockKvSet,
  mockShareLinkUpdate,
  mockLoggerInfo,
  mockLoggerError,
  mockLoggerWarn,
} = vi.hoisted(() => ({
  mockValidateDownloadRequest: vi.fn(),
  mockPrepareGoogleDriveUrl: vi.fn(),
  mockPrepareResponseHeaders: vi.fn(),
  mockGetAccessToken: vi.fn(),
  mockGetFileDetailsFromDrive: vi.fn(),
  mockLogActivity: vi.fn(),
  mockTrackBandwidth: vi.fn(),
  mockKvGet: vi.fn(),
  mockKvSet: vi.fn(),
  mockShareLinkUpdate: vi.fn(),
  mockLoggerInfo: vi.fn(),
  mockLoggerError: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute: (
    handler: (context: { request: NextRequest }) => Promise<Response>,
  ) => {
    return async (request: NextRequest) => {
      return await handler({ request });
    };
  },
}));

vi.mock("@/lib/services/download", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/services/download")>();
  return {
    validateDownloadRequest: mockValidateDownloadRequest,
    prepareGoogleDriveUrl: mockPrepareGoogleDriveUrl,
    prepareResponseHeaders: mockPrepareResponseHeaders,
    isInlineSafeMimeType: actual.isInlineSafeMimeType,
    isPlaybackRequest: actual.isPlaybackRequest,
  };
});

vi.mock("@/lib/drive", () => ({
  getAccessToken: mockGetAccessToken,
  getFileDetailsFromDrive: mockGetFileDetailsFromDrive,
}));

vi.mock("@/lib/activityLogger", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@/lib/analyticsTracker", () => ({
  trackBandwidth: mockTrackBandwidth,
}));

vi.mock("@/lib/kv", () => ({
  kv: {
    get: mockKvGet,
    set: mockKvSet,
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    shareLink: {
      update: mockShareLinkUpdate,
    },
  },
}));

const { mockApplyWatermark } = vi.hoisted(() => ({
  mockApplyWatermark: vi.fn(),
}));

vi.mock("@/lib/watermark", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/watermark")>()),
  applyWatermark: mockApplyWatermark,
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    info: mockLoggerInfo,
    error: mockLoggerError,
    warn: mockLoggerWarn,
  },
}));

const { mockGetAnyFileDetails, mockGetDownloadStream } = vi.hoisted(() => ({
  mockGetAnyFileDetails: vi.fn(),
  mockGetDownloadStream: vi.fn(),
}));
vi.mock("@/lib/storage", () => ({
  getAnyFileDetails: mockGetAnyFileDetails,
  getDownloadStream: mockGetDownloadStream,
}));

import { GET, HEAD } from "@/app/api/download/route";
import { ERROR_MESSAGES } from "@/lib/constants";

function createContext(overrides?: {
  fileId?: string;
  range?: string | null;
  shareRecord?:
    | { jti: string; hasWatermark?: boolean; watermarkText?: string | null }
    | undefined;
  email?: string;
}) {
  return {
    context: {
      fileId: overrides?.fileId ?? "file-123",
      shareToken: null,
      accessTokenParam: null,
      range: overrides?.range ?? null,
      isStream: !!overrides?.range,
      shareRecord: overrides?.shareRecord,
    },
    session: overrides?.email
      ? { user: { email: overrides.email } }
      : { user: { email: "user@example.com" } },
  };
}

describe("app/api/download route", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockValidateDownloadRequest.mockResolvedValue(createContext());
    mockGetAccessToken.mockResolvedValue("access-token");
    mockGetFileDetailsFromDrive.mockResolvedValue({
      id: "file-123",
      name: "sample.mp4",
      mimeType: "video/mp4",
      size: "4",
    });
    mockPrepareGoogleDriveUrl.mockReturnValue({
      url: "https://www.googleapis.com/drive/v3/files/file-123?alt=media",
      mimeType: "video/mp4",
      filename: "sample.mp4",
    });
    mockPrepareResponseHeaders.mockImplementation(() => {
      return new Headers({ "Content-Type": "video/mp4" });
    });
    mockKvGet.mockResolvedValue(null);
    mockKvSet.mockResolvedValue("OK");
    mockLogActivity.mockResolvedValue(undefined);
    mockTrackBandwidth.mockResolvedValue(undefined);

    global.fetch = vi.fn().mockResolvedValue(
      new Response("data", {
        status: 200,
        headers: {
          "Content-Length": "4",
          "Content-Type": "video/mp4",
        },
      }),
    ) as unknown as typeof fetch;
  });

  it("returns validation error payload from download service", async () => {
    mockValidateDownloadRequest.mockResolvedValue({
      context: createContext().context,
      session: null,
      error: { error: "invalid request", status: 400 },
    });

    const response = await GET(
      new NextRequest("http://localhost:3000/api/download?fileId=file-123"),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid request",
    });
  });

  it("returns 404 when file metadata cannot be loaded", async () => {
    mockGetFileDetailsFromDrive.mockResolvedValue(null);

    const response = await GET(
      new NextRequest("http://localhost:3000/api/download?fileId=file-123"),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: ERROR_MESSAGES.FILE_NOT_FOUND,
    });
  });

  it("handles HEAD request without downloading file stream", async () => {
    const response = await HEAD(
      new NextRequest("http://localhost:3000/api/download?fileId=file-123", {
        method: "HEAD",
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
    expect(response.headers.get("Content-Length")).toBe("4");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("passes PDF export requests through for Google Workspace previews", async () => {
    mockGetFileDetailsFromDrive.mockResolvedValue({
      id: "file-123",
      name: "Doc",
      mimeType: "application/vnd.google-apps.document",
      size: undefined,
    });

    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/download?fileId=file-123&export=pdf",
      ),
    );

    expect(response.status).toBe(200);
    expect(mockPrepareGoogleDriveUrl).toHaveBeenCalledWith(
      "file-123",
      expect.objectContaining({
        mimeType: "application/vnd.google-apps.document",
      }),
      "pdf",
      false,
    );
  });

  it("marks preview responses as inline and no-store", async () => {
    mockPrepareResponseHeaders.mockImplementation(() => {
      return new Headers({
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="sample.pdf"',
        "Cache-Control": "public, max-age=31536000, immutable",
      });
    });

    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/download?fileId=file-123&preview=1",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(
      'inline; filename="sample.pdf"',
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate",
    );
  });

  it("keeps non-inline-safe preview responses as attachments", async () => {
    mockPrepareGoogleDriveUrl.mockReturnValue({
      url: "https://www.googleapis.com/drive/v3/files/file-123?alt=media",
      mimeType: "text/html",
      filename: "page.txt",
    });
    mockPrepareResponseHeaders.mockImplementation(() => {
      return new Headers({
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="page.txt"',
        "Cache-Control": "public, max-age=31536000, immutable",
      });
    });

    const response = await GET(
      new NextRequest(
        "http://localhost:3000/api/download?fileId=file-123&preview=1",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="page.txt"',
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-cache, must-revalidate",
    );
  });

  it("streams file and records activity on successful GET", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/download?fileId=file-123"),
    );

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("data");

    expect(mockKvGet).toHaveBeenCalledWith(
      expect.stringContaining("loop_prevent:download:file-123"),
    );
    expect(mockKvSet).toHaveBeenCalledWith(
      expect.stringContaining("loop_prevent:download:file-123"),
      "1",
      { ex: 5 },
    );
    expect(mockLogActivity).toHaveBeenCalledWith(
      "DOWNLOAD",
      expect.objectContaining({
        itemName: "sample.mp4",
        itemId: "file-123",
      }),
    );
    expect(mockTrackBandwidth).toHaveBeenCalledWith(4);
  });

  it("returns upstream api error when google drive fetch fails", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: "Upstream denied" },
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      ),
    ) as unknown as typeof fetch;

    const response = await GET(
      new NextRequest("http://localhost:3000/api/download?fileId=file-123"),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "Failed to fetch the file from Google Drive",
    });
    expect(mockLoggerError).toHaveBeenCalled();
  });

  describe("watermarked shares (Z2-04)", () => {
    const watermarkedShare = {
      jti: "share-1",
      hasWatermark: true,
      watermarkText: "ACME",
    };

    beforeEach(() => {
      mockPrepareGoogleDriveUrl.mockReturnValue({
        url: "https://www.googleapis.com/drive/v3/files/file-123?alt=media",
        mimeType: "application/pdf",
        filename: "report.pdf",
      });
      mockGetFileDetailsFromDrive.mockResolvedValue({
        id: "file-123",
        name: "report.pdf",
        mimeType: "application/pdf",
        size: "4",
      });
    });

    it("ignores a Range header so the watermark cannot be skipped", async () => {
      mockValidateDownloadRequest.mockResolvedValue(
        createContext({ range: "bytes=0-", shareRecord: watermarkedShare }),
      );
      mockApplyWatermark.mockResolvedValue(Buffer.from("watermarked"));

      const response = await GET(
        new NextRequest("http://localhost:3000/api/download?fileId=file-123", {
          headers: { range: "bytes=0-" },
        }),
      );

      const googleHeaders = vi.mocked(global.fetch).mock.calls[0][1]
        ?.headers as Headers;
      expect(googleHeaders.get("Range")).toBeNull();
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("watermarked");
      expect(mockApplyWatermark).toHaveBeenCalledWith(
        expect.any(Buffer),
        "application/pdf",
        "ACME",
      );
    });

    it("refuses to serve the file when the watermark fails", async () => {
      mockValidateDownloadRequest.mockResolvedValue(
        createContext({ shareRecord: watermarkedShare }),
      );
      mockApplyWatermark.mockResolvedValue(null);

      const response = await GET(
        new NextRequest("http://localhost:3000/api/download?fileId=file-123"),
      );

      expect(response.status).toBe(500);
      expect(await response.text()).not.toBe("data");
    });
  });

  describe("local and provider files", () => {
    const fileId = "local-storage:movies/a.mp4";
    const url = `http://localhost:3000/api/download?fileId=${encodeURIComponent(fileId)}`;
    const useContext = (overrides: Parameters<typeof createContext>[0]) =>
      mockValidateDownloadRequest.mockResolvedValue(
        createContext({ fileId, ...overrides }),
      );

    it("answers HEAD from metadata without opening the file", async () => {
      useContext({});
      mockGetAnyFileDetails.mockResolvedValue({
        name: "a.mp4",
        mimeType: "video/mp4",
        size: "10",
      });

      const response = await HEAD(new NextRequest(url, { method: "HEAD" }));

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Length")).toBe("10");
      expect(mockGetDownloadStream).not.toHaveBeenCalled();
      expect(mockLogActivity).not.toHaveBeenCalled();
    });

    it.each([
      ["bytes=0-", 1],
      ["bytes=5-", 0],
    ])("serves %s and logs it %i time(s)", async (range, logged) => {
      useContext({ range });
      mockGetDownloadStream.mockResolvedValue({
        stream: new Response("56789").body,
        size: 10,
        mimeType: "video/mp4",
        filename: "a.mp4",
        status: 206,
        contentRange: "bytes 5-9/10",
        contentLength: 5,
      });

      const response = await GET(new NextRequest(url));

      expect(mockGetDownloadStream).toHaveBeenCalledWith(fileId, range);
      expect(response.status).toBe(206);
      expect(response.headers.get("Content-Range")).toBe("bytes 5-9/10");
      expect(response.headers.get("Content-Length")).toBe("5");
      expect(mockLogActivity).toHaveBeenCalledTimes(logged);
    });

    it("answers 416 for a range past the end", async () => {
      useContext({ range: "bytes=99-" });
      mockGetDownloadStream.mockResolvedValue({
        stream: new ReadableStream(),
        size: 10,
        mimeType: "video/mp4",
        filename: "a.mp4",
        status: 416,
        contentRange: "bytes */10",
      });

      const response = await GET(new NextRequest(url));

      expect(response.status).toBe(416);
      expect(response.headers.get("Content-Range")).toBe("bytes */10");
    });

    it("refuses to watermark a file over the size limit", async () => {
      useContext({ shareRecord: { jti: "s", hasWatermark: true } });
      const cancel = vi.fn();
      mockGetDownloadStream.mockResolvedValue({
        stream: new ReadableStream({ cancel }),
        size: 60 * 1024 * 1024,
        mimeType: "application/pdf",
        filename: "big.pdf",
      });

      expect((await GET(new NextRequest(url))).status).toBe(413);
      expect(cancel).toHaveBeenCalled();
      expect(mockApplyWatermark).not.toHaveBeenCalled();
    });
  });
});
