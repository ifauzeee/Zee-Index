// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTextPreview } from "@/lib/fetch-text";

const answer = (body: string, init: ResponseInit) =>
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, init)));

describe("fetchTextPreview", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for the first 2 MB and says when there is more", async () => {
    answer("start", {
      status: 206,
      headers: { "Content-Range": "bytes 0-2097151/9000000" },
    });
    expect(await fetchTextPreview("/f")).toEqual({
      text: "start",
      truncated: true,
    });
    expect(fetch).toHaveBeenCalledWith("/f", {
      headers: { Range: "bytes=0-2097151" },
    });
  });

  it("shows a small file and an empty file", async () => {
    answer("hi", { status: 200, headers: { "Content-Length": "2" } });
    expect(await fetchTextPreview("/f")).toEqual({
      text: "hi",
      truncated: false,
    });
    answer("", { status: 416 });
    expect((await fetchTextPreview("/f")).text).toBe("");
  });

  it("does not show an error response as the file's text", async () => {
    answer('{"error":"no"}', { status: 403 });
    await expect(fetchTextPreview("/f")).rejects.toThrow("403");
  });

  it("refuses a whole large file", async () => {
    answer("x", { status: 200, headers: { "Content-Length": "9000000" } });
    await expect(fetchTextPreview("/f")).rejects.toThrow("whole file");
  });
});
