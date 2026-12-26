// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  validate: vi.fn(),
  details: vi.fn(),
  stream: vi.fn(),
  extract: vi.fn(),
  kvGet: vi.fn(),
  kvSet: vi.fn(),
}));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute:
    (handler: (context: { request: NextRequest }) => Promise<Response>) =>
    (request: NextRequest) =>
      handler({ request }),
}));
vi.mock("@/lib/services/download", () => ({
  validateDownloadRequest: mocks.validate,
  prepareGoogleDriveUrl: (id: string) => ({ url: `https://drive.test/${id}` }),
}));
vi.mock("@/lib/drive", () => ({ getAccessToken: async () => "token" }));
vi.mock("@/lib/storage", () => ({
  getAnyFileDetails: mocks.details,
  getDownloadStream: mocks.stream,
}));
vi.mock("@/lib/audio-cover", () => ({
  COVER_READ_BYTES: 1000,
  extractAudioCover: mocks.extract,
}));
vi.mock("@/lib/kv", () => ({ kv: { get: mocks.kvGet, set: mocks.kvSet } }));

import { GET } from "@/app/api/audio-cover/route";

const get = (id = "song") =>
  (GET as unknown as (request: NextRequest) => Promise<Response>)(
    new NextRequest(`http://localhost/api/audio-cover?fileId=${id}`),
  );
const fetchMock = vi.fn();

describe("GET /api/audio-cover", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async () => new Response("audio"));
    mocks.validate.mockResolvedValue({ context: { fileId: "song" } });
    mocks.details.mockResolvedValue({
      id: "song",
      name: "song.mp3",
      mimeType: "audio/mpeg",
      modifiedTime: "2026-01-01",
    });
    mocks.kvGet.mockResolvedValue(null);
    mocks.extract.mockResolvedValue(Buffer.from("cover"));
  });

  it("reads only the start of the file and remembers the cover", async () => {
    const response = await get();

    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toMatch(/^private/);
    expect(await response.text()).toBe("cover");
    expect(fetchMock.mock.calls[0][1].headers.Range).toBe("bytes=0-999");
    expect(mocks.kvSet).toHaveBeenCalledWith(
      "zee-index:audio-cover:song:2026-01-01",
      Buffer.from("cover").toString("base64"),
      { ex: expect.any(Number) },
    );
  });

  it("refuses a file the visitor cannot open, even with a stored cover", async () => {
    mocks.validate.mockResolvedValue({
      context: { fileId: "" },
      error: { error: "Access Denied", status: 403 },
    });
    mocks.kvGet.mockResolvedValue("Y292ZXI=");

    expect((await get()).status).toBe(403);
    expect(mocks.kvGet).not.toHaveBeenCalled();
  });

  it("answers 204 for a song without a cover and does not read it again", async () => {
    mocks.extract.mockResolvedValue(null);
    expect((await get()).status).toBe(204);

    mocks.kvGet.mockResolvedValue(mocks.kvSet.mock.calls[0][1]);
    expect((await get()).status).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not open files that are not audio", async () => {
    mocks.details.mockResolvedValue({ id: "a", mimeType: "video/mp4" });
    expect((await get()).status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not remember a failed read", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 429 }));
    expect((await get()).status).toBe(502);
    expect(mocks.kvSet).not.toHaveBeenCalled();
  });

  it("reads at most four files at the same time", async () => {
    let active = 0;
    let peak = 0;
    mocks.extract.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return null;
    });
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => get()),
    );
    expect(responses.every((response) => response.status === 204)).toBe(true);
    expect(peak).toBe(4);
  });
});
