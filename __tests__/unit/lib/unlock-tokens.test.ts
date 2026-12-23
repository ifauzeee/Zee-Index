// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";

const { mockFindUnique, mockGetAppConfig, SECRET } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockGetAppConfig: vi.fn(),
  SECRET: "test-share-secret-key-with-at-least-32-chars",
}));

vi.mock("@/lib/db", () => ({
  db: { protectedFolder: { findUnique: mockFindUnique } },
}));
vi.mock("@/lib/app-config", () => ({ getAppConfig: mockGetAppConfig }));
vi.mock("@/lib/local-auth-secret", () => ({
  getLocalStorageAuthSecret: () => new TextEncoder().encode(SECRET),
}));

import { memoryCache } from "@/lib/memory-cache";
import {
  FOLDER_PASSWORD_CACHE_PREFIX,
  isHttpsRequest,
  isLocalUnlockValid,
  isStreamTokenFor,
  issueFolderToken,
  issueLocalUnlockToken,
  issueStreamToken,
  readFolderToken,
} from "@/lib/unlock-tokens";

const secret = new TextEncoder().encode(SECRET);

describe("lib/unlock-tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SHARE_SECRET_KEY", SECRET);
    memoryCache.deleteByPrefix(FOLDER_PASSWORD_CACHE_PREFIX);
    mockFindUnique.mockResolvedValue({ password: "hash-1" });
    mockGetAppConfig.mockResolvedValue({
      localStorageAuthEnabled: true,
      localStoragePassword: "local-hash-1",
    });
  });

  it("opens the folder while its password is the same", async () => {
    const token = await issueFolderToken("folder-1", "hash-1");
    expect(await readFolderToken(token)).toBe("folder-1");
  });

  it("stops opening the folder when the password changes or is removed", async () => {
    const token = await issueFolderToken("folder-1", "hash-1");
    mockFindUnique.mockResolvedValue({ password: "hash-2" });
    expect(await readFolderToken(token)).toBeNull();
    memoryCache.deleteByPrefix(FOLDER_PASSWORD_CACHE_PREFIX);
    mockFindUnique.mockResolvedValue(null);
    expect(await readFolderToken(token)).toBeNull();
  });

  it("opens only the file a stream token was made for", async () => {
    const token = await issueStreamToken("file-1");
    expect(await isStreamTokenFor(token, "file-1")).toBe(true);
    expect(await isStreamTokenFor(token, "file-2")).toBe(false);
    expect(await readFolderToken(token)).toBeNull();
    const folderToken = await issueFolderToken("file-1", "hash-1");
    expect(await isStreamTokenFor(folderToken, "file-1")).toBe(false);
  });

  it("rejects other tokens signed with the same key", async () => {
    const shareToken = await new SignJWT({ folderId: "folder-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(secret);
    expect(await readFolderToken(shareToken)).toBeNull();
    expect(await readFolderToken("garbage")).toBeNull();
  });

  it("ends a local unlock when the local password changes", async () => {
    mockFindUnique.mockResolvedValue(null);
    const token = await issueLocalUnlockToken(secret, "local-hash-1");
    expect(await isLocalUnlockValid(token)).toBe(true);
    mockGetAppConfig.mockResolvedValue({
      localStorageAuthEnabled: true,
      localStoragePassword: "local-hash-2",
    });
    expect(await isLocalUnlockValid(token)).toBe(false);
  });

  it("detects HTTPS behind a proxy", () => {
    const request = (proto?: string) =>
      new Request("http://localhost/x", {
        headers: proto ? { "x-forwarded-proto": proto } : undefined,
      });
    expect(isHttpsRequest(request("https"))).toBe(true);
    expect(isHttpsRequest(request("https, http"))).toBe(true);
    expect(isHttpsRequest(request())).toBe(false);
  });
});
