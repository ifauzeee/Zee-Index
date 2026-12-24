const VALID_IMAGE_HOSTS = [
  "googleusercontent.com",
  "google.com",
  "lh3.googleusercontent.com",
] as const;

export function isAllowedImageHost(hostname: string): boolean {
  const normalizedHost = hostname.toLowerCase();
  return VALID_IMAGE_HOSTS.some(
    (host) => normalizedHost === host || normalizedHost.endsWith(`.${host}`),
  );
}

const AVIF_BRANDS = new Set(["avif", "avis"]);

type RasterFormat = "jpeg" | "png" | "gif" | "webp" | "avif";

/**
 * Identify an allowed raster format from its magic bytes, or null for
 * anything else (SVG in any encoding, SVGZ, TIFF, JP2, HTML, ...).
 */
export function detectRasterFormat(buffer: Buffer): RasterFormat | null {
  if (buffer.length < 12) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }
  if (
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }
  const ascii = (start: number, end: number) =>
    buffer.subarray(start, end).toString("latin1");
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(4, 8) === "ftyp" && AVIF_BRANDS.has(ascii(8, 12))) return "avif";
  return null;
}
