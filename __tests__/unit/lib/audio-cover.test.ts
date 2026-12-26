// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { extractAudioCover } from "@/lib/audio-cover";

let png: Buffer;
beforeAll(async () => {
  png = await sharp({
    create: { width: 640, height: 400, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
});

/** An ID3v2.3 tag, with one APIC frame when a picture is given. */
function mp3(picture?: Buffer): Buffer {
  let frame: Buffer = Buffer.alloc(0);
  if (picture) {
    const body = Buffer.concat([
      Buffer.from("\0image/png\0\x03\0", "latin1"),
      picture,
    ]);
    const head = Buffer.alloc(10);
    head.write("APIC", "latin1");
    head.writeUInt32BE(body.length, 4);
    frame = Buffer.concat([head, body]);
  }
  const size = frame.length;
  const header = Buffer.from([
    ...Buffer.from("ID3\x03\0\0", "latin1"),
    (size >> 21) & 0x7f,
    (size >> 14) & 0x7f,
    (size >> 7) & 0x7f,
    size & 0x7f,
  ]);
  return Buffer.concat([header, frame, Buffer.alloc(4096)]);
}

const streamOf = (data: Buffer) =>
  new Response(new Uint8Array(data)).body as ReadableStream<Uint8Array>;

describe("extractAudioCover", () => {
  it("returns the embedded picture as a small WebP", async () => {
    const cover = await extractAudioCover(streamOf(mp3(png)), "audio/mpeg");
    const { format, width, height } = await sharp(cover!).metadata();
    expect({ format, width, height }).toEqual({
      format: "webp",
      width: 320,
      height: 200,
    });
  });

  it("returns null without a picture, or with one that is not an image", async () => {
    expect(await extractAudioCover(streamOf(mp3()), "audio/mpeg")).toBeNull();
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(
      await extractAudioCover(streamOf(mp3(svg)), "audio/mpeg"),
    ).toBeNull();
  });

  it("returns null for a file it cannot read", async () => {
    expect(
      await extractAudioCover(streamOf(Buffer.from("no")), "audio/flac"),
    ).toBeNull();
  });

  it("stops reading once the cover is found", async () => {
    // 128 kbit/s MP3 frames, as many as a 20 MB file has.
    const frame = Buffer.alloc(417);
    frame.writeUInt32BE(0xfffb9000);
    const chunk = Buffer.concat(Array(150).fill(frame));
    const chunks = 330;
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > chunks) return controller.close();
        controller.enqueue(new Uint8Array(sent++ ? chunk : mp3(png)));
      },
    });
    expect(await extractAudioCover(stream, "audio/mpeg")).not.toBeNull();
    expect(sent).toBeLessThan(10);
  });
});
