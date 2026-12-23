import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const {
  mockCheckAuth,
  mockHandleAuthRedirect,
  mockJwtVerify,
  mockFindUnique,
  mockGetRootFolderId,
  mockGetAccessToken,
  mockFetchMetadata,
} = vi.hoisted(() => ({
  mockCheckAuth: vi.fn(),
  mockHandleAuthRedirect: vi.fn(),
  mockJwtVerify: vi.fn(),
  mockFindUnique: vi.fn(),
  mockGetRootFolderId: vi.fn(),
  mockGetAccessToken: vi.fn(),
  mockFetchMetadata: vi.fn(),
}));

vi.mock("@/lib/auth-check", () => ({
  checkAuth: mockCheckAuth,
  handleAuthRedirect: mockHandleAuthRedirect,
}));

vi.mock("jose", () => ({
  jwtVerify: mockJwtVerify,
}));

vi.mock("@/lib/db", () => ({
  db: { shareLink: { findUnique: mockFindUnique } },
}));

vi.mock("@/lib/config", () => ({
  getRootFolderId: mockGetRootFolderId,
}));

vi.mock("@/lib/drive/auth", () => ({
  getAccessToken: mockGetAccessToken,
}));

vi.mock("@/lib/drive/fetchers", () => ({
  fetchMetadata: mockFetchMetadata,
}));

import {
  validateShareToken,
  validateFolderToken,
  handleFindPath,
  validateDownloadTokenSignature,
} from "@/lib/middleware-helpers";

describe("lib/middleware-helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHARE_SECRET_KEY =
      "test-share-secret-key-with-at-least-32-chars";

    mockHandleAuthRedirect.mockImplementation(
      (request: NextRequest, pathname: string, error?: string) => {
        const redirectUrl = new URL("/login", request.url);
        redirectUrl.searchParams.set("callbackUrl", pathname);
        if (error) {
          redirectUrl.searchParams.set("error", error);
        }
        return NextResponse.redirect(redirectUrl);
      },
    );
  });

  describe("validateShareToken", () => {
    const LINK = {
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3_600_000),
      loginRequired: false,
    };
    beforeEach(() => mockFindUnique.mockResolvedValue(LINK));

    it("returns api 401 when the share token is invalid", async () => {
      mockJwtVerify.mockRejectedValueOnce(new Error("invalid token"));

      const request = new NextRequest("http://localhost:3000/api/files");
      const response = await validateShareToken(
        request,
        "bad-token",
        "/api/files",
        true,
      );

      expect(response?.status).toBe(401);
      await expect(response?.json()).resolves.toEqual({
        error: "ShareLinkExpired",
      });
    });

    it("returns null for a valid share token so the normal flow continues", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { jti: "share-1", loginRequired: false },
      });

      const request = new NextRequest("http://localhost:3000/api/files");
      const response = await validateShareToken(
        request,
        "share-token",
        "/api/files",
        true,
      );

      expect(response).toBeNull();
    });

    it("returns api 401 when the share link jti is revoked", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { jti: "share-revoked", loginRequired: false },
      });
      mockFindUnique.mockResolvedValueOnce({
        ...LINK,
        revokedAt: new Date(),
      });

      const request = new NextRequest("http://localhost:3000/api/files");
      const response = await validateShareToken(
        request,
        "share-token",
        "/api/files",
        true,
      );

      expect(response?.status).toBe(401);
      await expect(response?.json()).resolves.toEqual({
        error: "ShareLinkExpired",
      });
    });

    it("redirects to login when the share link jti is revoked", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { jti: "share-revoked", loginRequired: false },
      });
      mockFindUnique.mockResolvedValueOnce({
        ...LINK,
        revokedAt: new Date(),
      });

      const request = new NextRequest("http://localhost:3000/share/demo");
      const response = await validateShareToken(
        request,
        "share-token",
        "/share/demo",
        false,
      );

      expect(response?.status).toBe(307);
      expect(response?.headers.get("location")).toContain("/login");
      expect(response?.headers.get("location")).toContain("ShareLinkExpired");
    });

    it("redirects guests to login when the share token requires authentication", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { jti: "share-2", loginRequired: true },
      });
      mockFindUnique.mockResolvedValueOnce({ ...LINK, loginRequired: true });
      mockCheckAuth.mockResolvedValueOnce({ isAuthenticated: false });

      const request = new NextRequest("http://localhost:3000/share/demo");
      const response = await validateShareToken(
        request,
        "share-token",
        "/share/demo",
        false,
      );

      expect(mockCheckAuth).toHaveBeenCalled();
      expect(mockHandleAuthRedirect).toHaveBeenCalledWith(
        request,
        "/share/demo",
        "GuestAccessDenied",
      );
      expect(response?.status).toBe(307);
      expect(response?.headers.get("location")).toContain("/login");
    });

    it("returns null for a login-required share token when the user is signed in", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { jti: "share-3", loginRequired: true },
      });
      mockFindUnique.mockResolvedValueOnce({ ...LINK, loginRequired: true });
      mockCheckAuth.mockResolvedValueOnce({ isAuthenticated: true });

      const request = new NextRequest("http://localhost:3000/share/demo");
      const response = await validateShareToken(
        request,
        "share-token",
        "/share/demo",
        false,
      );

      expect(response).toBeNull();
    });
  });

  describe("validateFolderToken", () => {
    it("returns null when the folder token cookie is missing", async () => {
      const request = new NextRequest("http://localhost:3000/folder/demo");
      const response = await validateFolderToken(
        request,
        "folder-1",
        false,
        () => NextResponse.next(),
      );

      expect(response).toBeNull();
    });

    it("sets the folder authorization header when the token matches the folder", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { folderId: "folder-1" },
      });

      const request = new NextRequest("http://localhost:3000/folder/folder-1", {
        headers: {
          cookie: "folder_token_folder-1=valid-token",
        },
      });

      const response = await validateFolderToken(
        request,
        "folder-1",
        false,
        () => NextResponse.next(),
      );

      expect(response).not.toBeNull();
      expect(response?.headers.get("x-folder-authorized")).toBe("true");
    });
  });

  describe("handleFindPath", () => {
    it("redirects to root when the id parameter is missing", async () => {
      const request = new NextRequest("http://localhost:3000/findpath");

      const response = await handleFindPath(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("http://localhost:3000/");
    });

    it("redirects folders directly to the folder page", async () => {
      mockGetAccessToken.mockResolvedValueOnce("access-token");
      mockFetchMetadata.mockResolvedValueOnce({
        id: "folder-1",
        name: "Protected Folder",
        mimeType: "application/vnd.google-apps.folder",
        parents: [],
        trashed: false,
      });

      const request = new NextRequest(
        "http://localhost:3000/findpath?id=folder-1",
      );

      const response = await handleFindPath(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/folder/folder-1",
      );
    });

    it("redirects files to the file detail route and preserves view mode", async () => {
      mockGetAccessToken.mockResolvedValueOnce("access-token");
      mockFetchMetadata.mockResolvedValueOnce({
        id: "file-1",
        name: "My File.mp4",
        mimeType: "video/mp4",
        parents: ["parent-1"],
        trashed: false,
      });
      mockGetRootFolderId.mockResolvedValueOnce("root-folder");

      const request = new NextRequest(
        "http://localhost:3000/findpath?id=file-1&view=true",
      );

      const response = await handleFindPath(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/folder/parent-1/file/file-1/my-file.mp4?view=true",
      );
    });
  });

  describe("validateDownloadTokenSignature", () => {
    it("returns null when no tokens are provided", async () => {
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1",
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).toBeNull();
    });

    it("returns null when a valid share_token is provided", async () => {
      mockJwtVerify.mockResolvedValueOnce({ payload: { jti: "share-1" } });
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1&share_token=valid-token",
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).toBeNull();
      expect(mockJwtVerify).toHaveBeenCalledWith(
        "valid-token",
        expect.anything(),
        expect.anything(),
      );
    });

    it("returns 401 when an invalid share_token is provided", async () => {
      mockJwtVerify.mockRejectedValueOnce(new Error("invalid signature"));
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1&share_token=invalid-token",
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).not.toBeNull();
      expect(response!.status).toBe(401);
      await expect(response!.json()).resolves.toEqual({
        error: "Invalid share token signature",
      });
    });

    it("returns null when a valid access_token query param is provided", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { folderId: "folder-1" },
      });
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1&access_token=valid-token",
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).toBeNull();
    });

    it("returns 401 when an invalid access_token query param is provided", async () => {
      mockJwtVerify.mockRejectedValueOnce(new Error("invalid signature"));
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1&access_token=invalid-token",
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).not.toBeNull();
      expect(response!.status).toBe(401);
      await expect(response!.json()).resolves.toEqual({
        error: "Invalid access token signature",
      });
    });

    it("returns null when a valid Authorization bearer token is provided", async () => {
      mockJwtVerify.mockResolvedValueOnce({
        payload: { folderId: "folder-1" },
      });
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1",
        {
          headers: {
            authorization: "Bearer valid-token",
          },
        },
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).toBeNull();
    });

    it("returns 401 when an invalid Authorization bearer token is provided", async () => {
      mockJwtVerify.mockRejectedValueOnce(new Error("invalid signature"));
      const request = new NextRequest(
        "http://localhost:3000/api/download?fileId=file-1",
        {
          headers: {
            authorization: "Bearer invalid-token",
          },
        },
      );
      const response = await validateDownloadTokenSignature(request);
      expect(response).not.toBeNull();
      expect(response!.status).toBe(401);
      await expect(response!.json()).resolves.toEqual({
        error: "Invalid access token signature",
      });
    });
  });
});
