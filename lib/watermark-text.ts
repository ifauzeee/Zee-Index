/**
 * The standard PDF fonts only have the Windows-1252 letters, and the server
 * has no font for scripts such as Chinese, so other text cannot be drawn.
 */
export function isWatermarkTextSupported(text: string): boolean {
  return /^[\x20-\x7e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/.test(text);
}
