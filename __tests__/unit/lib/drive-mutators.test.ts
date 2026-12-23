// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { fetchWithRetry, getFileDetailsFromDrive } = vi.hoisted(() => ({
  fetchWithRetry: vi.fn(),
  getFileDetailsFromDrive: vi.fn(),
}));
vi.mock("@/lib/drive/client", () => ({ fetchWithRetry }));
vi.mock("@/lib/drive/fetchers", () => ({ getFileDetailsFromDrive }));
vi.mock("@/lib/drive/auth", () => ({ getAccessToken: async () => "token" }));

import { deleteForever, moveToTrash, restoreTrash } from "@/lib/drive/mutators";

const A = "1AbCdEfGhIjKlMnOpQrStUvWxYz01234A";
const B = "1AbCdEfGhIjKlMnOpQrStUvWxYz01234B";

beforeEach(() => vi.clearAllMocks());

it("reports the files Google refused next to the ones it changed", async () => {
  fetchWithRetry.mockImplementation(async (url: string) =>
    url.includes(A)
      ? Response.json({ id: A, name: "a.txt" })
      : new Response(null, { status: 403 }),
  );

  const result = await moveToTrash([A, B]);

  expect(result).toEqual({ done: [{ id: A, name: "a.txt" }], failed: [B] });
});

it.each([
  [moveToTrash, true],
  [restoreTrash, false],
])("%o only changes the trashed flag", async (change, trashed) => {
  fetchWithRetry.mockResolvedValue(Response.json({ id: A }));

  await change(A);

  const [, init] = fetchWithRetry.mock.calls[0];
  expect(init.method).toBe("PATCH");
  expect(JSON.parse(init.body)).toEqual({ trashed });
});

it.each([
  [204, { done: [{ id: A, name: "a.txt", parents: ["p"] }], failed: [] }],
  // Already gone: a retry after a lost answer is not a failure.
  [404, { done: [{ id: A, name: "a.txt", parents: ["p"] }], failed: [] }],
  [403, { done: [], failed: [A] }],
])("deleteForever with status %i", async (status, expected) => {
  getFileDetailsFromDrive.mockResolvedValue({ name: "a.txt", parents: ["p"] });
  fetchWithRetry.mockResolvedValue(new Response(null, { status }));

  expect(await deleteForever(A)).toEqual(expected);
});

it("calls nobody when one of the ids is not a Drive id", async () => {
  await expect(deleteForever([A, "../../about"])).rejects.toThrow();
  expect(fetchWithRetry).not.toHaveBeenCalled();
});
