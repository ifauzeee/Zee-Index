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

/** `and …` clause for the file type filter; empty when there is none. */
export function getMimeQuery(mimeType?: string | null): string {
  switch (mimeType) {
    case "image":
      return " and mimeType contains 'image/'";
    case "video":
      return " and mimeType contains 'video/'";
    case "audio":
      return " and mimeType contains 'audio/'";
    case "pdf":
      return " and mimeType = 'application/pdf'";
    case "folder":
      return " and mimeType = 'application/vnd.google-apps.folder'";
    default:
      return "";
  }
}

/** `and …` clause for the modified date filter; empty when there is none. */
export function getDateQuery(modifiedTime?: string | null): string {
  const now = Date.now();
  let dateString = "";

  if (modifiedTime === "today") {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    dateString = today.toISOString();
  } else if (modifiedTime === "week") {
    const lastWeek = new Date(now - 7 * 24 * 60 * 60 * 1000);
    lastWeek.setHours(0, 0, 0, 0);
    dateString = lastWeek.toISOString();
  } else if (modifiedTime === "month") {
    const lastMonth = new Date(now);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    lastMonth.setHours(0, 0, 0, 0);
    dateString = lastMonth.toISOString();
  }

  if (dateString) {
    return ` and modifiedTime > '${dateString}'`;
  }
  return "";
}
