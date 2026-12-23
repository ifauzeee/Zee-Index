/**
 * Escape a value interpolated into a Google Drive query string.
 *
 * The Drive API uses single quotes as string delimiters and backslash as the
 * escape character. Doubling single quotes (`''`) escapes the delimiter but
 * leaves a literal backslash in the value to be interpreted as an escape by
 * the query parser, so backslashes are escaped first and quotes second.
 */
export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Builds the `minSize` (in MB) filter. Drive queries have no size term, so it
 * has to run on the results. Returns null when the value is invalid.
 */
export function createMinSizeFilter(
  minSize: string | null,
): ((file: { size?: string | null }) => boolean) | null {
  if (!minSize) return () => true;
  const megabytes = Number(minSize);
  if (!Number.isFinite(megabytes) || megabytes < 0) return null;
  const bytes = megabytes * 1024 * 1024;
  return (file) => Number(file.size ?? 0) >= bytes;
}
