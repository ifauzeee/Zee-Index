import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  filesListFolder: vi.fn(),
  filesUploadSessionStart: vi.fn(),
  filesUploadSessionFinish: vi.fn(),
}));
vi.mock("dropbox", () => ({
  Dropbox: class {
    constructor() {
      Object.assign(this, client);
    }
  },
  DropboxAuth: class {},
}));

import { DropboxStorageProvider } from "@/lib/storage/providers/dropbox";

describe("DropboxStorageProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STORAGE_DROPBOX_BASEPATH", "/Zee");
  });

  it("strips a base path written in capitals from the ids", async () => {
    client.filesListFolder.mockResolvedValue({
      result: {
        has_more: false,
        entries: [
          { ".tag": "file", name: "A.txt", path_lower: "/zee/docs/a.txt" },
        ],
      },
    });

    const { files } = await new DropboxStorageProvider().listFiles("dropbox:");

    expect(files[0].id).toBe("dropbox:docs/a.txt");
  });

  it("reports a failed listing instead of an empty folder", async () => {
    client.filesListFolder.mockRejectedValue(new Error("expired token"));

    await expect(
      new DropboxStorageProvider().listFiles("dropbox:"),
    ).rejects.toThrow("expired token");
  });

  it("forgets an upload that went idle", async () => {
    vi.useFakeTimers();
    client.filesUploadSessionStart.mockResolvedValue({
      result: { session_id: "s" },
    });
    const provider = new DropboxStorageProvider();
    const cancelled = await provider.startUploadSession("dropbox:", "a.txt");
    vi.advanceTimersByTime(16 * 60 * 1000);
    await provider.startUploadSession("dropbox:", "b.txt");
    vi.useRealTimers();

    await expect(
      provider.finishUploadSession(cancelled, new ArrayBuffer(1)),
    ).rejects.toThrow("not found or expired");
  });

  it("never overwrites a file on upload", async () => {
    client.filesUploadSessionStart.mockResolvedValue({
      result: { session_id: "s" },
    });
    client.filesUploadSessionFinish.mockResolvedValue({
      result: { name: "a (1).txt", path_lower: "/zee/a (1).txt", size: 1 },
    });
    const provider = new DropboxStorageProvider();
    const token = await provider.startUploadSession("dropbox:", "a.txt");

    const file = await provider.finishUploadSession(token, new ArrayBuffer(1));

    expect(
      client.filesUploadSessionFinish.mock.calls[0][0].commit,
    ).toMatchObject({ mode: { ".tag": "add" }, autorename: true });
    expect(file?.name).toBe("a (1).txt");
  });
});
