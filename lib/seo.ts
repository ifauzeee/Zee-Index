/** Search engines stay out unless the owner opens the site to them. */
export function isIndexingAllowed(): boolean {
  return process.env.ALLOW_SEARCH_INDEXING?.trim().toLowerCase() === "true";
}
