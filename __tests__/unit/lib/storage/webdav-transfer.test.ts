// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WebDavStorageProvider } from "@/lib/storage/providers/webdav";

// A tiny WebDAV server, so the real client's requests are checked.
const files = new Map<string, Buffer>();
const putLengths: (string | undefined)[] = [];
let server: Server;

const propfind = (href: string, size: number) =>
  `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:getcontentlength>${size}</d:getcontentlength><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = decodeURIComponent(req.url!);
    const file = files.get(url);
    if (req.method === "PUT") {
      putLengths.push(req.headers["content-length"]);
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        files.set(url, Buffer.concat(chunks));
        res.writeHead(201).end();
      });
      return;
    }
    if (!file) return void res.writeHead(404).end();
    if (req.method === "PROPFIND") {
      res
        .writeHead(207, { "Content-Type": "application/xml" })
        .end(propfind(url, file.length));
      return;
    }
    const [, start, end] =
      req.headers.range?.match(/bytes=(\d+)-(\d+)/)?.map(Number) ?? [];
    if (start === undefined) return void res.writeHead(200).end(file);
    res.writeHead(206).end(file.subarray(start, end + 1));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  process.env.STORAGE_WEBDAV_URL = `http://127.0.0.1:${port}`;
  process.env.STORAGE_WEBDAV_BASEPATH = "/base";
});

afterAll(() => {
  server.close();
  delete process.env.STORAGE_WEBDAV_URL;
  delete process.env.STORAGE_WEBDAV_BASEPATH;
});

const bytes = (text: string) => new TextEncoder().encode(text).buffer;

describe("WebDAV transfers", () => {
  let provider: WebDavStorageProvider;

  beforeEach(() => {
    files.clear();
    putLengths.length = 0;
    provider = new WebDavStorageProvider();
  });

  it("uploads chunks as one file and keeps a file with the same name", async () => {
    files.set("/base/docs/a.txt", Buffer.from("old"));

    const first = await provider.startUploadSession("webdav:docs", "a.txt");
    const second = await provider.startUploadSession("webdav:docs", "b.txt");
    await provider.appendUploadSession(first, bytes("abc"), 0);
    await provider.appendUploadSession(second, bytes("xyz"), 0);
    const saved = await provider.finishUploadSession(first, bytes("def"), 3);
    await provider.finishUploadSession(second, bytes("!"), 3);

    expect(saved).toMatchObject({
      id: "webdav:docs/a (1).txt",
      name: "a (1).txt",
      size: "6",
    });
    expect(files.get("/base/docs/a.txt")?.toString()).toBe("old");
    expect(files.get("/base/docs/a (1).txt")?.toString()).toBe("abcdef");
    expect(files.get("/base/docs/b.txt")?.toString()).toBe("xyz!");
    expect(putLengths).toEqual(["6", "4"]);
  });

  it("rejects a chunk out of order and an unknown session", async () => {
    const token = await provider.startUploadSession("webdav:", "a.txt");
    await expect(
      provider.appendUploadSession(token, bytes("abc"), 3),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      provider.appendUploadSession("nope", bytes("abc"), 0),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("serves a byte range", async () => {
    files.set("/base/v.mp4", Buffer.from("0123456789"));

    const part = await provider.getDownload("webdav:v.mp4", "bytes=2-4");
    expect(part).toMatchObject({
      status: 206,
      size: 10,
      contentRange: "bytes 2-4/10",
      contentLength: 3,
    });
    expect(await new Response(part!.stream).text()).toBe("234");

    const past = await provider.getDownload("webdav:v.mp4", "bytes=10-");
    expect(past).toMatchObject({ status: 416, contentRange: "bytes */10" });
  });
});
