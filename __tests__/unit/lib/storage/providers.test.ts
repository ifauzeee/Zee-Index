import { describe, it, expect, beforeEach, vi } from "vitest";

// The real SDKs take seconds to load, and vi.resetModules() reloads them for
// every test, which made these tests time out on a busy machine (audit Q-04).
// The factory only needs constructors that can be called.
vi.mock("@aws-sdk/client-s3", () => {
  class Stub {}
  return {
    S3Client: Stub,
    ListObjectsV2Command: Stub,
    GetObjectCommand: Stub,
    HeadObjectCommand: Stub,
    DeleteObjectCommand: Stub,
    CopyObjectCommand: Stub,
  };
});
vi.mock("dropbox", () => {
  class Stub {}
  return { Dropbox: Stub, DropboxAuth: Stub };
});
vi.mock("webdav", () => ({ createClient: () => ({}) }));

describe("storage provider factory", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("returns an S3 provider when STORAGE_PROVIDER=s3 and bucket is set", async () => {
    process.env.STORAGE_PROVIDER = "s3";
    process.env.STORAGE_S3_BUCKET = "my-bucket";
    process.env.STORAGE_S3_ENDPOINT = "https://s3.example.com";
    process.env.STORAGE_S3_REGION = "auto";
    const mod = await import("@/lib/storage/providers");
    const provider = mod.getActiveProvider();
    expect(provider).not.toBeNull();
    expect(provider?.idPrefix).toBe("s3:");
    expect(provider?.rootId).toBe("s3:");
    expect(mod.isProviderId("s3:folder/abc")).toBe(true);
    expect(mod.isProviderId("drive-file-id")).toBe(false);
  });

  it("returns a WebDAV provider when STORAGE_PROVIDER=webdav and url is set", async () => {
    process.env.STORAGE_PROVIDER = "webdav";
    process.env.STORAGE_WEBDAV_URL = "https://dav.example.com";
    const mod = await import("@/lib/storage/providers");
    const provider = mod.getActiveProvider();
    expect(provider).not.toBeNull();
    expect(provider?.idPrefix).toBe("webdav:");
    expect(provider?.rootId).toBe("webdav:");
    expect(mod.isProviderId("webdav:path/file")).toBe(true);
  });

  it("returns null for google-drive default (no external provider)", async () => {
    process.env.STORAGE_PROVIDER = "google-drive";
    delete process.env.STORAGE_S3_BUCKET;
    delete process.env.STORAGE_WEBDAV_URL;
    const mod = await import("@/lib/storage/providers");
    expect(mod.getActiveProvider()).toBeNull();
    expect(mod.isProviderId("anything")).toBe(false);
  });

  it("returns null when s3 provider selected but bucket missing", async () => {
    process.env.STORAGE_PROVIDER = "s3";
    delete process.env.STORAGE_S3_BUCKET;
    const mod = await import("@/lib/storage/providers");
    expect(mod.getActiveProvider()).toBeNull();
  });

  it("returns a Dropbox provider when STORAGE_PROVIDER=dropbox and token is set", async () => {
    process.env.STORAGE_PROVIDER = "dropbox";
    process.env.STORAGE_DROPBOX_ACCESS_TOKEN = "sl.test-token";
    const mod = await import("@/lib/storage/providers");
    const provider = mod.getActiveProvider();
    expect(provider).not.toBeNull();
    expect(provider?.idPrefix).toBe("dropbox:");
    expect(provider?.rootId).toBe("dropbox:");
    expect(provider?.source).toBe("dropbox");
    expect(mod.isProviderId("dropbox:/photos")).toBe(true);
  });

  it("accepts a Dropbox refresh token on its own", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "dropbox");
    vi.stubEnv("STORAGE_DROPBOX_ACCESS_TOKEN", "");
    vi.stubEnv("STORAGE_DROPBOX_REFRESH_TOKEN", "refresh");
    const mod = await import("@/lib/storage/providers");
    expect(mod.getActiveProvider()?.source).toBe("dropbox");
  });

  it("returns null when dropbox provider selected but token missing", async () => {
    process.env.STORAGE_PROVIDER = "dropbox";
    delete process.env.STORAGE_DROPBOX_ACCESS_TOKEN;
    const mod = await import("@/lib/storage/providers");
    expect(mod.getActiveProvider()).toBeNull();
  });
});
