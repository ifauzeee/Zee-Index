import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const params = vi.hoisted(() => ({ fileId: "file-1", revisionId: "rev-1" }));

vi.mock("@/lib/api-middleware", () => ({
  createAdminRoute:
    (handler: (ctx: any) => Promise<Response>) => (request: NextRequest) =>
      handler({ request, params }),
}));
vi.mock("@/lib/drive", () => ({ getAccessToken: async () => "secret" }));

import { GET } from "@/app/api/files/[fileId]/revisions/[revisionId]/route";

const get = () => GET(new NextRequest("http://localhost/x"));
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  params.revisionId = "rev-1";
});

it("streams the revision as an attachment", async () => {
  fetchMock.mockResolvedValue(
    new Response("<script>", {
      headers: { "Content-Type": "text/html", "Content-Length": "8" },
    }),
  );
  const response = await get();
  expect(fetchMock.mock.calls[0][0]).toBe(
    "https://www.googleapis.com/drive/v3/files/file-1/revisions/rev-1?alt=media",
  );
  expect(await response.text()).toBe("<script>");
  expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
  expect(response.headers.get("Content-Disposition")).toBe("attachment");
  expect(response.headers.get("Content-Length")).toBe("8");
});

it("answers 502 when Drive refuses and 400 for a malformed id", async () => {
  fetchMock.mockResolvedValue(new Response("", { status: 403 }));
  expect((await get()).status).toBe(502);

  params.revisionId = "../x";
  expect((await get()).status).toBe(400);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
