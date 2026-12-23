// next/og up to 16.3.5 has an RCE in ImageResponse (GHSA-vcvr-r3jv-pc5j).
const MAX_OG_TITLE_LENGTH = 120;

export function clampOgTitle(rawTitle: string | null): string {
  if (!rawTitle) return "Zee Index";
  // Clamp by code point so an emoji at the boundary is not split in half.
  return Array.from(rawTitle).slice(0, MAX_OG_TITLE_LENGTH).join("");
}
