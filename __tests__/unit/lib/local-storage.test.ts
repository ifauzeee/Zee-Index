import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_ROOT,
  isPathInsideLocalRoot,
  normalizeLocalStorageId,
  getLocalChunkTempKey,
  assertValidLocalChunkRange,
} from "@/lib/storage/local";
import { FILE_REQUEST_MAX_BYTES } from "@/lib/constants";

describe("lib/storage/local", () => {
  it("accepts files that stay inside the local storage root", () => {
    const safePath = path.join(LOCAL_ROOT, "folder", "file.txt");

    expect(isPathInsideLocalRoot(safePath)).toBe(true);
  });

  it("rejects sibling paths that only share the same prefix", () => {
    const escapedPath = path.join(`${LOCAL_ROOT}-escape`, "secret.txt");

    expect(isPathInsideLocalRoot(escapedPath)).toBe(false);
  });

  it("rejects parent-directory traversal outside the root", () => {
    const escapedPath = path.resolve(LOCAL_ROOT, "..", "secret.txt");

    expect(isPathInsideLocalRoot(escapedPath)).toBe(false);
  });

  describe("normalizeLocalStorageId", () => {
    it("collapses `..` segments to a path that stays inside the root", () => {
      expect(normalizeLocalStorageId("local-storage:a/../b/c.txt")).toBe(
        "local-storage:b/c.txt",
      );
    });

    it("returns null when the id escapes the local storage root", () => {
      expect(normalizeLocalStorageId("local-storage:../etc")).toBeNull();
    });

    it("returns an empty path for the bare prefix", () => {
      expect(normalizeLocalStorageId("local-storage:")).toBe("local-storage:");
    });

    it("treats `.` as the local storage root", () => {
      expect(normalizeLocalStorageId("local-storage:.")).toBe("local-storage:");
    });

    it("strips surrounding slashes", () => {
      expect(normalizeLocalStorageId("local-storage:/a/b/")).toBe(
        "local-storage:a/b",
      );
    });

    it("normalizes windows separators", () => {
      expect(normalizeLocalStorageId("local-storage:a\\b\\c.txt")).toBe(
        "local-storage:a/b/c.txt",
      );
    });

    it("returns null for a NUL byte", () => {
      expect(normalizeLocalStorageId("local-storage:a\0b")).toBeNull();
    });

    it("leaves an already-canonical id unchanged", () => {
      expect(normalizeLocalStorageId("local-storage:public/a.txt")).toBe(
        "local-storage:public/a.txt",
      );
    });

    it("returns null for an id without the local storage prefix", () => {
      expect(normalizeLocalStorageId("s3:bucket/a.txt")).toBeNull();
    });
  });

  describe("local upload chunking", () => {
    it("derives distinct temp keys for different uploads", () => {
      expect(getLocalChunkTempKey("folder-a", "file.txt", "id-1")).not.toBe(
        getLocalChunkTempKey("folder-a", "file.txt", "id-2"),
      );
    });

    it("derives the same temp key for a retried chunk", () => {
      expect(getLocalChunkTempKey("folder-a", "file.txt", "id-1")).toBe(
        getLocalChunkTempKey("folder-a", "file.txt", "id-1"),
      );
    });

    it("accepts the first chunk", () => {
      expect(() =>
        assertValidLocalChunkRange(0, 99, 100, 0, 100),
      ).not.toThrow();
    });

    it("rejects a chunk that leaves a gap", () => {
      // 60 bytes are expected but only 20 are on disk yet
      expect(() => assertValidLocalChunkRange(60, 79, 100, 20, 20)).toThrow(
        "Invalid Content-Range",
      );
    });

    it("accepts a retried chunk with the same start", () => {
      expect(() =>
        assertValidLocalChunkRange(20, 39, 100, 20, 20),
      ).not.toThrow();
    });

    it("rejects a retried chunk whose bytes differ from what is on disk", async () => {
      const fsMod = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const tmpRoot = await fsMod.mkdtemp(
        pathMod.join(os.tmpdir(), "zee-local-"),
      );
      process.env.LOCAL_STORAGE_PATH = tmpRoot;

      vi.resetModules();
      const storage = await import("@/lib/storage/local");

      // Chunk [0-4] = "aaaaa" then [5-9] = "bbbbb" (partial; total 15).
      await storage.saveLocalChunk(
        "local-storage-upload://local-storage:/dup.txt/id",
        new TextEncoder().encode("aaaaa").buffer,
        "bytes 0-4/15",
      );
      await storage.saveLocalChunk(
        "local-storage-upload://local-storage:/dup.txt/id",
        new TextEncoder().encode("bbbbb").buffer,
        "bytes 5-9/15",
      );

      // A retried chunk [5-9] with different bytes must be rejected, not
      // silently overwrite the bytes already stored (corrupts the final file).
      await expect(
        storage.saveLocalChunk(
          "local-storage-upload://local-storage:/dup.txt/id",
          new TextEncoder().encode("xxxxx").buffer,
          "bytes 5-9/15",
        ),
      ).rejects.toThrow("Invalid Content-Range");

      // ...while an identical retry of the same range stays allowed.
      const result = await storage.saveLocalChunk(
        "local-storage-upload://local-storage:/dup.txt/id",
        new TextEncoder().encode("bbbbb").buffer,
        "bytes 5-9/15",
      );
      expect(result.status).toBe("partial");

      delete process.env.LOCAL_STORAGE_PATH;
      await fsMod.rm(tmpRoot, { recursive: true, force: true });
    });

    it("rejects total larger than the file-request cap", () => {
      expect(() =>
        assertValidLocalChunkRange(0, 99, FILE_REQUEST_MAX_BYTES + 1, 0, 100),
      ).toThrow("Invalid Content-Range");
    });

    it("rejects body length that does not match the range", () => {
      expect(() => assertValidLocalChunkRange(0, 19, 100, 0, 10)).toThrow(
        "Invalid Content-Range",
      );
    });

    it("rejects an inverted range", () => {
      expect(() => assertValidLocalChunkRange(50, 40, 100, 50, 0)).toThrow(
        "Invalid Content-Range",
      );
    });

    it("rejects an end offset past the total", () => {
      expect(() => assertValidLocalChunkRange(0, 100, 100, 0, 101)).toThrow(
        "Invalid Content-Range",
      );
    });
  });

  describe("local download paths", () => {
    it("rejects symlinks whose targets escape the local root", async (ctx) => {
      const fs = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const tmpRoot = await fs.mkdtemp(pathMod.join(os.tmpdir(), "zee-local-"));
      const outsideRoot = await fs.mkdtemp(
        pathMod.join(os.tmpdir(), "zee-outside-"),
      );
      const previousRoot = process.env.LOCAL_STORAGE_PATH;
      try {
        process.env.LOCAL_STORAGE_PATH = tmpRoot;
        await fs.writeFile(pathMod.join(tmpRoot, "inside.txt"), "inside");
        const outsideFile = pathMod.join(outsideRoot, "secret.txt");
        await fs.writeFile(outsideFile, "secret");
        await fs.symlink(
          outsideFile,
          pathMod.join(tmpRoot, "escape.txt"),
          "file",
        );

        vi.resetModules();
        const storage = await import("@/lib/storage/local");
        const insideHandle = await storage.openLocalDownload("inside.txt");
        const insideStream = storage.createLocalDownloadStream(insideHandle);
        const insideContents = await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = [];
          insideStream.on("data", (chunk: Buffer | string) =>
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
          );
          insideStream.on("end", () =>
            resolve(Buffer.concat(chunks).toString()),
          );
          insideStream.on("error", reject);
        });
        expect(insideContents).toBe("inside");

        const swappingPath = pathMod.join(tmpRoot, "swapping.txt");
        await fs.writeFile(swappingPath, "validated");
        const swappingHandle = await storage.openLocalDownload("swapping.txt");
        await fs.unlink(swappingPath);
        await fs.symlink(outsideFile, swappingPath, "file");
        const swappedContents = await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = [];
          const stream = storage.createLocalDownloadStream(swappingHandle);
          stream.on("data", (chunk: Buffer | string) =>
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
          );
          stream.on("end", () => resolve(Buffer.concat(chunks).toString()));
          stream.on("error", reject);
        });
        expect(swappedContents).toBe("validated");

        await expect(storage.openLocalDownload("escape.txt")).rejects.toThrow();
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code === "EPERM" ||
          (error as NodeJS.ErrnoException).code === "EACCES"
        ) {
          // Windows without developer mode cannot create symlinks.
          ctx.skip();
        }
        throw error;
      } finally {
        if (previousRoot === undefined) delete process.env.LOCAL_STORAGE_PATH;
        else process.env.LOCAL_STORAGE_PATH = previousRoot;
        await fs.rm(tmpRoot, { recursive: true, force: true });
        await fs.rm(outsideRoot, { recursive: true, force: true });
      }
    });
  });

  describe("saveLocalChunk writes", () => {
    it("refuses to overwrite an existing destination file", async () => {
      // Simulate the storage root as a temp dir, reload the module so
      // LOCAL_ROOT points there.
      const fs = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const tmpRoot = await fs.mkdtemp(pathMod.join(os.tmpdir(), "zee-local-"));
      process.env.LOCAL_STORAGE_PATH = tmpRoot;

      vi.resetModules();
      const storage = await import("@/lib/storage/local");

      // First upload completes and lands "note.txt" in the root.
      await storage.saveLocalChunk(
        "local-storage-upload://local-storage:/note.txt/id",
        new TextEncoder().encode("hello").buffer,
        "bytes 0-4/5",
      );

      // A second upload of the same name is stored next to it.
      const second = await storage.saveLocalChunk(
        "local-storage-upload://local-storage:/note.txt/id",
        new TextEncoder().encode("world").buffer,
        "bytes 0-4/5",
      );
      expect(second.file?.id).toBe("local-storage:note (1).txt");

      const finalContent = await fs.readFile(
        pathMod.join(tmpRoot, "note.txt"),
        "utf8",
      );
      expect(finalContent).toBe("hello");

      delete process.env.LOCAL_STORAGE_PATH;
      await fs.rm(tmpRoot, { recursive: true, force: true });
    });

    it("removes idle .partial files older than the cutoff", async () => {
      const fsPromises = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const tmpRoot = await fsPromises.mkdtemp(
        pathMod.join(os.tmpdir(), "zee-local-"),
      );
      process.env.LOCAL_STORAGE_PATH = tmpRoot;

      vi.resetModules();
      const storage = await import("@/lib/storage/local");

      // Seed one partial file with a stale mtime.
      const partialDir = pathMod.join(tmpRoot, ".tmp", "uploads");
      await fsPromises.mkdir(partialDir, { recursive: true });
      const stale = pathMod.join(partialDir, "abc123.partial");
      await fsPromises.writeFile(stale, "incomplete");
      const now = Date.now();
      const old = new Date(now - 25 * 60 * 60 * 1000).getTime();
      await fsPromises.utimes(stale, new Date(old), new Date(old));

      const removed = await storage.cleanupIdleLocalUploads(
        24 * 60 * 60 * 1000,
        now,
      );

      expect(removed).toBe(1);
      await expect(fsPromises.access(stale)).rejects.toBeTruthy();

      delete process.env.LOCAL_STORAGE_PATH;
      await fsPromises.rm(tmpRoot, { recursive: true, force: true });
    });

    it("keeps fresh .partial files", async () => {
      const fsPromises = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const tmpRoot = await fsPromises.mkdtemp(
        pathMod.join(os.tmpdir(), "zee-local-"),
      );
      process.env.LOCAL_STORAGE_PATH = tmpRoot;

      vi.resetModules();
      const storage = await import("@/lib/storage/local");

      const partialDir = pathMod.join(tmpRoot, ".tmp", "uploads");
      await fsPromises.mkdir(partialDir, { recursive: true });
      const fresh = pathMod.join(partialDir, "def456.partial");
      await fsPromises.writeFile(fresh, "incomplete");

      const removed = await storage.cleanupIdleLocalUploads(
        24 * 60 * 60 * 1000,
        Date.now(),
      );

      expect(removed).toBe(0);
      await expect(fsPromises.access(fresh)).resolves.toBeUndefined();

      delete process.env.LOCAL_STORAGE_PATH;
      await fsPromises.rm(tmpRoot, { recursive: true, force: true });
    });
  });

  describe("with files on disk", () => {
    let root: string;
    let storage: typeof import("@/lib/storage/local");
    let getDownloadStream: typeof import("@/lib/storage").getDownloadStream;

    beforeEach(async () => {
      root = await fs.mkdtemp(path.join(os.tmpdir(), "zee-local-"));
      vi.stubEnv("LOCAL_STORAGE_PATH", root);
      vi.stubEnv("NEXT_PUBLIC_ENABLE_LOCAL_STORAGE", "true");
      vi.resetModules();
      storage = await import("@/lib/storage/local");
      ({ getDownloadStream } = await import("@/lib/storage"));
    });

    afterEach(async () => {
      vi.unstubAllEnvs();
      await fs.rm(root, { recursive: true, force: true });
    });

    it("serves a byte range, also for names with a percent sign", async () => {
      await fs.writeFile(path.join(root, "100%.txt"), "0123456789");
      const id = "local-storage:100%.txt";

      const part = await getDownloadStream(id, "bytes=2-4");
      expect(part).toMatchObject({
        status: 206,
        size: 10,
        contentRange: "bytes 2-4/10",
        contentLength: 3,
      });
      expect(await new Response(part!.stream).text()).toBe("234");

      const whole = await getDownloadStream(id);
      expect(await new Response(whole!.stream).text()).toBe("0123456789");

      expect(await getDownloadStream(id, "bytes=10-")).toMatchObject({
        status: 416,
        contentRange: "bytes */10",
      });
    });

    it("hides unfinished uploads and other dot entries", async () => {
      await storage.listLocalFiles("");
      const id = ".tmp/uploads/a.partial";
      await fs.writeFile(path.join(root, id), "private");

      expect(storage.normalizeLocalStorageId(`local-storage:${id}`)).toBeNull();
      expect(await storage.getLocalFileDetails(id)).toBeNull();
      expect(await getDownloadStream(`local-storage:${id}`)).toBeNull();
      await expect(storage.listLocalFiles(".tmp")).rejects.toThrow();
    });

    it("lists the rest of a folder when one entry cannot be read", async () => {
      await fs.writeFile(path.join(root, "good.txt"), "x");
      await fs.writeFile(path.join(root, "broken.txt"), "x");
      const stat = fs.stat;
      const promises = await import("fs/promises");
      const spy = vi
        .spyOn(promises.default, "stat")
        .mockImplementation(((file: string) =>
          file.endsWith("broken.txt")
            ? Promise.reject(new Error("ENOENT"))
            : stat(file)) as never);

      const { files } = await storage.listLocalFiles("");
      spy.mockRestore();

      expect(files.map((file) => file.name)).toEqual(["good.txt"]);
    });

    it("keeps two uploads of the same name apart", async () => {
      const first = storage.createLocalUploadUrl("local-storage:in", "a.txt");
      const second = storage.createLocalUploadUrl("local-storage:in", "a.txt");
      const send = (url: string, text: string, range: string) =>
        storage.saveLocalChunk(
          url,
          new TextEncoder().encode(text).buffer,
          range,
        );

      await send(first, "aaa", "bytes 0-2/6");
      await send(second, "bbb", "bytes 0-2/6");
      await Promise.all([
        send(first, "AAA", "bytes 3-5/6"),
        send(second, "BBB", "bytes 3-5/6"),
      ]);

      const names = ["a.txt", "a (1).txt"];
      const contents = await Promise.all(
        names.map((name) => fs.readFile(path.join(root, "in", name), "utf8")),
      );
      expect(contents.sort()).toEqual(["aaaAAA", "bbbBBB"]);
    });

    it("creates a folder once and refuses unsafe names", async () => {
      const folder = await storage.createLocalFolder("", "Photos");
      expect(folder).toMatchObject({
        id: "local-storage:Photos",
        isFolder: true,
      });
      expect((await storage.createLocalFolder("", "Photos"))?.id).toBe(
        folder?.id,
      );
      for (const name of ["..", "a/b", ".hidden"]) {
        await expect(storage.createLocalFolder("", name)).rejects.toThrow();
      }
    });
  });
});
