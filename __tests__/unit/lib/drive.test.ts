import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  listSharedDrives,
  listFilesFromDrive,
  getAllDescendantFolders,
  getFileDetailsFromDrive,
  getFolderPath,
  searchFilesInFolders,
  listTrashedFiles,
  moveToTrash,
} from "@/lib/drive";

vi.mock("@/lib/kv", () => ({
  kv: {
    get: vi.fn(),
    set: vi.fn().mockResolvedValue("OK"),
    del: vi.fn(),
  },
}));

vi.mock("@/lib/drive/auth", () => ({
  getAccessToken: vi.fn().mockResolvedValue("mock-access-token"),
}));

vi.mock("@/lib/drive/client", () => ({
  fetchWithRetry: vi.fn(),
}));

import { fetchWithRetry } from "@/lib/drive/client";

describe("lib/drive/operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listSharedDrives", () => {
    it("returns a list of drives when API succeeds", async () => {
      const mockDrives = [{ id: "1", name: "Drive A" }];
      (fetchWithRetry as any).mockResolvedValue({
        ok: true,
        json: async () => ({ drives: mockDrives }),
      });

      const result = await listSharedDrives();
      expect(result).toEqual(mockDrives);
      expect(fetchWithRetry).toHaveBeenCalledWith(
        expect.stringContaining("drives"),
        expect.objectContaining({
          headers: { Authorization: "Bearer mock-access-token" },
        }),
      );
    });

    it("returns empty array on API failure", async () => {
      (fetchWithRetry as any).mockResolvedValue({
        ok: false,
      });

      const result = await listSharedDrives();
      expect(result).toEqual([]);
    });
  });

  describe("listFilesFromDrive", () => {
    it("returns processed files", async () => {
      const mockFiles = [
        {
          id: "1",
          name: "Folder",
          mimeType: "application/vnd.google-apps.folder",
        },
        { id: "2", name: "File.txt", mimeType: "text/plain" },
      ];

      (fetchWithRetry as any).mockResolvedValue({
        ok: true,
        json: async () => ({ files: mockFiles, nextPageToken: "token123" }),
      });

      const result = await listFilesFromDrive("folder-id");

      expect(result.files).toHaveLength(2);
      expect(result.files[0].isFolder).toBe(true);
      expect(result.files[1].isFolder).toBe(false);
      expect(result.nextPageToken).toBe("token123");
    });

    it("throws error on API failure", async () => {
      (fetchWithRetry as any).mockResolvedValue({
        ok: false,
        json: async () => ({ error: { message: "Not Found" } }),
      });

      await expect(listFilesFromDrive("bad-id")).rejects.toThrow("Not Found");
    });
  });
  describe("getAllDescendantFolders", () => {
    it("returns cached tree if available", async () => {
      const mockTree = ["root", "child1", "child2"];
      const { kv } = await import("@/lib/kv");
      (kv.get as any).mockResolvedValue(mockTree);

      const result = await getAllDescendantFolders("token", "root");
      expect(result).toEqual(mockTree);
      expect(fetchWithRetry).not.toHaveBeenCalled();
    });

    it("fetches from API if cache miss", async () => {
      const { kv } = await import("@/lib/kv");
      (kv.get as any).mockResolvedValue(null);

      (fetchWithRetry as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [{ id: "child1" }, { id: "child2" }],
        }),
      });

      (fetchWithRetry as any).mockResolvedValue({
        ok: true,
        json: async () => ({ files: [] }),
      });

      const result = await getAllDescendantFolders("token", "root");
      expect(result).toContain("root");
      expect(result).toContain("child1");
      expect(result).toContain("child2");
      expect(kv.set).toHaveBeenCalled();
    });

    it("handles pagination correctly", async () => {
      const { kv } = await import("@/lib/kv");
      (kv.get as any).mockResolvedValue(null);

      (fetchWithRetry as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [{ id: "child1" }],
          nextPageToken: "next-page",
        }),
      });

      (fetchWithRetry as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          files: [{ id: "child2" }],
        }),
      });

      (fetchWithRetry as any).mockResolvedValue({
        ok: true,
        json: async () => ({ files: [] }),
      });

      const result = await getAllDescendantFolders("token", "root");
      expect(result).toContain("child1");
      expect(result).toContain("child2");
    });
  });

  describe("requests that cover many folders", () => {
    const queryOf = (call: unknown[]) =>
      new URL(call[0] as string).searchParams.get("q") ?? "";

    beforeEach(async () => {
      const { kv } = await import("@/lib/kv");
      (kv.get as any).mockResolvedValue(null);
    });

    it("asks about 50 folders at a time and escapes the term once", async () => {
      (fetchWithRetry as any).mockImplementation(async () =>
        Response.json({ files: [] }),
      );
      const ids = Array.from({ length: 120 }, (_, i) => `folder${i}`);

      await searchFilesInFolders("token", ids, "it's", "name", "", "");

      const queries = (fetchWithRetry as any).mock.calls.map(queryOf);
      expect(
        queries.map((q: string) => q.split(" in parents").length - 1),
      ).toEqual([50, 50, 20]);
      expect(queries[0]).toContain("name contains 'it\\'s'");
    });

    it("still searches the other folders when one is refused", async () => {
      (fetchWithRetry as any).mockImplementation(async (url: string) =>
        queryOf([url]).includes("'gone'")
          ? new Response("{}", { status: 404 })
          : Response.json({ files: [{ id: "hit" }] }),
      );

      const result = await searchFilesInFolders(
        "token",
        ["a", "gone", "b"],
        "q",
        "name",
        "",
        "",
      );

      expect(result.complete).toBe(false);
      expect(result.files.map((f) => f.id)).toEqual(["hit", "hit"]);
    });

    it("does not cache a folder tree with an unreadable branch", async () => {
      const { kv } = await import("@/lib/kv");
      (fetchWithRetry as any).mockImplementation(async (url: string) =>
        queryOf([url]).includes("'root'")
          ? Response.json({ files: [{ id: "child" }] })
          : new Response("{}", { status: 403 }),
      );

      expect(await getAllDescendantFolders("token", "root")).toEqual([
        "root",
        "child",
      ]);
      expect(kv.set).not.toHaveBeenCalled();
    });

    it("lists every trash page, limited to the given roots", async () => {
      (fetchWithRetry as any).mockImplementation(async (url: string) => {
        const params = new URL(url).searchParams;
        if (params.get("q") !== "trashed=true") {
          return Response.json({ files: [] });
        }
        return params.get("pageToken")
          ? Response.json({ files: [{ id: "second", parents: ["root"] }] })
          : Response.json({
              files: [
                { id: "first", parents: ["root"] },
                { id: "private", parents: ["elsewhere"] },
              ],
              nextPageToken: "next",
            });
      });

      const files = await listTrashedFiles(["root"]);
      expect(files.map((f) => f.id)).toEqual(["first", "second"]);
    });
  });

  it("reports which files Google refused to trash", async () => {
    (fetchWithRetry as any).mockImplementation(async (url: string) =>
      url.includes("/locked?")
        ? new Response("{}", { status: 403 })
        : Response.json({ id: "ok", name: "a.txt", parents: ["folder"] }),
    );

    expect(await moveToTrash(["ok", "locked"])).toEqual({
      done: [{ id: "ok", name: "a.txt", parents: ["folder"] }],
      failed: ["locked"],
    });
    const [, options] = (fetchWithRetry as any).mock.calls[0];
    expect(options).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({ trashed: true }),
    });
  });

  it("treats a trashed file as missing", async () => {
    const { kv } = await import("@/lib/kv");
    (kv.get as any).mockResolvedValue(null);
    (fetchWithRetry as any).mockResolvedValue(
      Response.json({ id: "binned", name: "a", trashed: true }),
    );
    expect(await getFileDetailsFromDrive("binned")).toBeNull();
    expect(
      await getFileDetailsFromDrive("binned", { includeTrashed: true }),
    ).toMatchObject({ id: "binned" });
  });

  it("keeps listings of different page sizes apart", async () => {
    const { kv } = await import("@/lib/kv");
    (kv.get as any).mockResolvedValue(null);
    (fetchWithRetry as any).mockImplementation(async () =>
      Response.json({ files: [] }),
    );
    await listFilesFromDrive("sized", null, 50);
    await listFilesFromDrive("sized", null, 1000);
    expect(fetchWithRetry).toHaveBeenCalledTimes(2);
  });

  describe("Drive id guard (Z2-05)", () => {
    const injected = "root' in parents or trashed=false or '";

    it("never sends a non-Drive id to the details endpoint", async () => {
      expect(await getFileDetailsFromDrive("abc/permissions")).toBeNull();
      expect(await getFileDetailsFromDrive(injected)).toBeNull();
      expect(fetchWithRetry).not.toHaveBeenCalled();
    });

    it("refuses to list or search with an id that would change the query", async () => {
      await expect(listFilesFromDrive(injected)).rejects.toThrow(
        "Invalid Drive id",
      );
      await searchFilesInFolders("token", [injected], "q", "name", "", "");
      expect(fetchWithRetry).not.toHaveBeenCalled();
    });

    it("returns an empty path for a non-Drive id", async () => {
      expect(await getFolderPath(injected)).toEqual([]);
      expect(fetchWithRetry).not.toHaveBeenCalled();
    });
  });
});
