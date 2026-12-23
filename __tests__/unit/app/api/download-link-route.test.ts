import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockValidate } = vi.hoisted(() => ({ mockValidate: vi.fn() }));

vi.mock("@/lib/api-middleware", () => ({
  createPublicRoute:
    (handler: (ctx: { request: NextRequest }) => Promise<Response>) =>
    (request: NextRequest) =>
      handler({ request }),
}));
vi.mock("@/lib/services/download", () => ({
  validateDownloadRequest: mockValidate,
}));
vi.mock("@/lib/unlock-tokens", () => ({
  issueStreamToken: async (id: string) => `stream-${id}`,
}));

import { GET } from "@/app/api/download/link/route";

const ask = (query: string) =>
  (GET as unknown as (request: NextRequest) => Promise<Response>)(
    new NextRequest(`http://localhost:3000/api/download/link?${query}`),
  );

describe("app/api/download/link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValidate.mockResolvedValue({ context: { fileId: "s3:a&b.mkv" } });
  });

  it("returns a link with a token for that file", async () => {
    const { url } = await (await ask("fileId=s3%3Aa%26b.mkv")).json();
    const params = new URL(url, "http://localhost:3000").searchParams;
    expect(params.get("fileId")).toBe("s3:a&b.mkv");
    expect(params.get("stream_token")).toBe("stream-s3:a&b.mkv");
  });

  it("passes on the refusal of the access check", async () => {
    mockValidate.mockResolvedValue({
      context: { fileId: "" },
      error: { error: "Access Denied", status: 403 },
    });
    expect((await ask("fileId=x")).status).toBe(403);
  });

  it.each(["stream_token", "share_token"])(
    "does not exchange a %s for a new link",
    async (name) => {
      expect((await ask(`fileId=x&${name}=t`)).status).toBe(400);
      expect(mockValidate).not.toHaveBeenCalled();
    },
  );
});
