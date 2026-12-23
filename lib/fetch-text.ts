/** More than this freezes the text viewers. */
const TEXT_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

/** The start of a text file, and whether there is more of it. */
export async function fetchTextPreview(
  url: string,
): Promise<{ text: string; truncated: boolean }> {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${TEXT_PREVIEW_MAX_BYTES - 1}` },
  });
  // An empty file has no first byte to ask for.
  if (response.status === 416) return { text: "", truncated: false };
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const total = Number(
    response.headers.get("Content-Range")?.split("/")[1] ??
      response.headers.get("Content-Length"),
  );
  if (response.status !== 206 && total > TEXT_PREVIEW_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error("The server sent the whole file");
  }
  return {
    text: await response.text(),
    truncated: total > TEXT_PREVIEW_MAX_BYTES,
  };
}
