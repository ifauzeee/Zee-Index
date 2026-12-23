import { beforeEach, expect, it, vi } from "vitest";

const { fileIndex, listFilesFromDrive, fetchWithRetry } = vi.hoisted(() => ({
  fileIndex: {
    upsert: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  listFilesFromDrive: vi.fn(),
  fetchWithRetry: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: { fileIndex, $transaction: vi.fn() } }));
vi.mock("@/lib/drive", () => ({
  getAccessToken: vi.fn().mockResolvedValue("token"),
  getAllDescendantFolders: vi.fn().mockResolvedValue([]),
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
});

it("stores Drive's string sizes as numbers and skips ones too big for the column", async () => {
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
    ["huge", null, null],
    ["folder", null, null],
  ]);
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
