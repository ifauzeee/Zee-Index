import { beforeEach, expect, it, vi } from "vitest";

const { fileIndex, getFolderTree, listFilesFromDrive, fetchWithRetry } =
  vi.hoisted(() => ({
    fileIndex: {
      upsert: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    getFolderTree: vi.fn(),
    listFilesFromDrive: vi.fn(),
    fetchWithRetry: vi.fn(),
  }));

vi.mock("@/lib/db", () => ({ db: { fileIndex, $transaction: vi.fn() } }));
vi.mock("@/lib/drive", () => ({
  getAccessToken: vi.fn().mockResolvedValue("token"),
  getFolderTree,
  listFilesFromDrive,
}));
vi.mock("@/lib/drive/client", () => ({ fetchWithRetry }));

import { reindexDrive } from "@/lib/search-index";
import {
  EXTRACTABLE_MIME_FILTER,
  MAX_EXTRACT_SIZE,
} from "@/lib/search/extractor";
import { indexAllPendingContent } from "@/lib/search/indexer";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_ROOT_FOLDER_ID", "root");
  getFolderTree.mockResolvedValue({ folderIds: ["root"], complete: true });
  fileIndex.findMany.mockResolvedValue([]);
});

it("stores Drive's string sizes as numbers, also above 2 GiB", async () => {
  const file = { name: "n", mimeType: "text/plain" };
  listFilesFromDrive.mockResolvedValue({
    files: [
      { ...file, id: "small", size: "1234" },
      { ...file, id: "huge", size: "3000000000" },
      { ...file, id: "folder" },
    ],
    nextPageToken: null,
  });

  await reindexDrive();

  const sizes = fileIndex.upsert.mock.calls.map(([arg]) => [
    arg.where.id,
    arg.create.size,
    arg.update.size,
  ]);
  expect(sizes).toEqual([
    ["small", 1234, 1234],
    ["huge", 3000000000, 3000000000],
    ["folder", null, null],
  ]);
});

const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-02-01T00:00:00.000Z";
const row = (id: string) => ({ id, modifiedTime: new Date(T1) });

it("removes deleted files and re-reads changed ones", async () => {
  fileIndex.findMany.mockResolvedValue([
    row("same"),
    row("edited"),
    row("gone"),
  ]);
  listFilesFromDrive.mockResolvedValue({
    files: [
      { id: "same", name: "s", mimeType: "text/plain", modifiedTime: T1 },
      { id: "edited", name: "e", mimeType: "text/plain", modifiedTime: T2 },
    ],
    nextPageToken: null,
  });

  await reindexDrive();

  expect(fileIndex.deleteMany.mock.calls).toEqual([
    [{ where: { id: { in: ["gone"] } } }],
  ]);
  const updates = fileIndex.upsert.mock.calls.map(([arg]) => arg.update);
  expect(updates[0]).not.toHaveProperty("contentText");
  expect(updates[1]).toHaveProperty("contentText", null);
});

it("keeps everything when part of Drive could not be read", async () => {
  fileIndex.findMany.mockResolvedValue([row("unseen")]);
  getFolderTree.mockResolvedValue({ folderIds: ["root"], complete: false });
  listFilesFromDrive.mockResolvedValue({ files: [], nextPageToken: null });

  await reindexDrive();

  expect(fileIndex.deleteMany).not.toHaveBeenCalled();
});

it("asks only for extractable files and saves their text", async () => {
  fileIndex.findMany.mockResolvedValue([
    { id: "doc", name: "doc.txt", mimeType: "text/plain", size: 20 },
    { id: "blank", name: "blank.txt", mimeType: "text/plain", size: 1 },
  ]);
  fetchWithRetry.mockImplementation(async (url: string) =>
    url.includes("/doc?")
      ? new Response("some searchable text")
      : new Response(" "),
  );

  const result = await indexAllPendingContent();

  expect(fileIndex.findMany.mock.calls[0][0].where).toEqual({
    contentText: null,
    size: { lte: MAX_EXTRACT_SIZE },
    OR: EXTRACTABLE_MIME_FILTER,
  });
  expect(result).toEqual({ indexed: 1, skipped: 0, failed: 1 });
  // "" takes the blank file out of the pending set.
  expect(fileIndex.update.mock.calls.map(([arg]) => arg)).toEqual([
    { where: { id: "doc" }, data: { contentText: "some searchable text" } },
    { where: { id: "blank" }, data: { contentText: "" } },
  ]);
});
