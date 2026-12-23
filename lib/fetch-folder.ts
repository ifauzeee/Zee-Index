import type { DriveFile } from "@/lib/drive";
import { RequestError } from "@/lib/errors";

/** Every item of a folder, following `nextPageToken`. For browser code. */
export async function fetchWholeFolder(
  folderId: string,
  tokens: { shareToken?: string | null; accessToken?: string | null } = {},
): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  const query = new URLSearchParams({ folderId });
  if (tokens.shareToken) query.set("share_token", tokens.shareToken);
  const headers: HeadersInit = tokens.accessToken
    ? { Authorization: `Bearer ${tokens.accessToken}` }
    : {};

  while (true) {
    const response = await fetch(`/api/files?${query}`, { headers });
    if (!response.ok) {
      throw new RequestError("Failed to load folder.", {
        status: response.status,
      });
    }
    const page: { files?: DriveFile[]; nextPageToken?: string | null } =
      await response.json();
    files.push(...(page.files ?? []));
    if (!page.nextPageToken) return files;
    query.set("pageToken", page.nextPageToken);
  }
}
