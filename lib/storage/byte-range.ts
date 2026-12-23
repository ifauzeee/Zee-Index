export type ByteRange = { start: number; end: number };

/**
 * One `Range` header against a known size. Null means "send the whole file":
 * no range, a malformed one, or several ranges at once.
 */
export function parseByteRange(
  range: string | null | undefined,
  size: number,
): ByteRange | "unsatisfiable" | null {
  const match = range?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match || size <= 0) return null;
  const [, first, last] = match;
  if (!first && !last) return null;

  if (!first) {
    const length = Number(last);
    if (length === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }

  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  if (last && Number(last) < start) return null;
  return { start, end: last ? Math.min(Number(last), size - 1) : size - 1 };
}

/**
 * A request for a later part of a file, such as seeking in a video. Anything
 * else (no range, from byte 0, a suffix, several ranges) can fetch a whole
 * file, so it counts as a download.
 */
export function isContinuationRange(range: string | null): boolean {
  return !!range && /^bytes=0*[1-9]\d*-\d*$/.test(range.trim());
}
