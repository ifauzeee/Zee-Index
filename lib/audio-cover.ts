import { parseWebStream, selectCover } from "music-metadata";
import sharp from "sharp";
import { detectRasterFormat } from "@/lib/image-proxy";
import { logger } from "@/lib/logger";

/**
 * Tags sit at the start of nearly every audio file, and the parser stops there.
 * shortcut: a long M4A with its index at the end shows the icon instead, read
 * the end of the file too when that matters.
 */
export const COVER_READ_BYTES = 8 * 1024 * 1024;

const COVER_SIZE = 320;
const MAX_INPUT_PIXELS = 50_000_000;

/** The embedded cover as a small WebP, or null when there is none to show. */
export async function extractAudioCover(
  stream: ReadableStream<Uint8Array>,
  mimeType: string,
): Promise<Buffer | null> {
  try {
    const { common } = await parseWebStream(
      stream,
      { mimeType },
      { duration: false, skipPostHeaders: true },
    );
    const picture = selectCover(common.picture);
    if (!picture) return null;

    const image = Buffer.from(picture.data);
    if (!detectRasterFormat(image)) return null;
    return await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(COVER_SIZE, COVER_SIZE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (err) {
    logger.debug({ err, mimeType }, "[AudioCover] Could not read the cover");
    return null;
  }
}
