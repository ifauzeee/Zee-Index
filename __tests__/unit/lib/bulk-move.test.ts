import { beforeEach, expect, it, vi } from "vitest";
import { bulkMove } from "@/lib/bulk-move";

const fetchMock =
  vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const bodies = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

it("sends one request per source folder", async () => {
  fetchMock.mockImplementation(async () => Response.json({ success: true }));
  const result = await bulkMove(
    [
      { id: "1", parents: ["a"] },
      { id: "2", parents: ["b"] },
      { id: "3", parents: ["a"] },
      { id: "4" },
      { id: "5", parents: ["target"] },
    ],
    "target",
    "open",
  );
  expect(result).toEqual({ failed: 0, error: undefined });
  expect(bodies()).toEqual([
    { fileIds: ["1", "3"], currentParentId: "a", newParentId: "target" },
    { fileIds: ["2"], currentParentId: "b", newParentId: "target" },
    { fileIds: ["4"], currentParentId: "open", newParentId: "target" },
  ]);
});

it("counts partial, refused and unknown-folder failures", async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json({ failed: 1 }, { status: 207 }))
    .mockResolvedValueOnce(
      Response.json({ error: "Access denied." }, { status: 403 }),
    );
  expect(
    await bulkMove(
      [
        { id: "1", parents: ["a"] },
        { id: "2", parents: ["a"] },
        { id: "3", parents: ["b"] },
        { id: "4" },
      ],
      "target",
    ),
  ).toEqual({ failed: 3, error: "Access denied." });
});
