import { expect, it, vi } from "vitest";
import { fetchWholeFolder } from "@/lib/fetch-folder";

it("follows every page and passes the tokens along", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ files: [{ id: "1" }], nextPageToken: "p2" }),
    )
    .mockResolvedValueOnce(
      Response.json({ files: [{ id: "2" }], nextPageToken: null }),
    );
  vi.stubGlobal("fetch", fetchMock);

  const files = await fetchWholeFolder("local-storage:a&b", {
    shareToken: "s",
    accessToken: "t",
  });
  expect(files.map((f) => f.id)).toEqual(["1", "2"]);

  const [url, init] = fetchMock.mock.calls[1];
  expect(Object.fromEntries(new URL(url, "http://x").searchParams)).toEqual({
    folderId: "local-storage:a&b",
    share_token: "s",
    pageToken: "p2",
  });
  expect(init.headers).toEqual({ Authorization: "Bearer t" });
});

it("throws with the status when the folder cannot be read", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 403 })),
  );
  await expect(fetchWholeFolder("x")).rejects.toMatchObject({ status: 403 });
});
