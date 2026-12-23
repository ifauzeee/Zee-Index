import type { DriveFile } from "@/lib/drive";
import { getParentFolderId } from "@/lib/file-location";

/**
 * Moves files that may come from different folders, as search results do. Drive
 * needs the folder each file leaves, so there is one request per source folder.
 */
export async function bulkMove(
  files: Array<Pick<DriveFile, "id" | "parents">>,
  newParentId: string,
  currentFolderId?: string | null,
): Promise<{ failed: number; error?: string }> {
  const groups = new Map<string, string[]>();
  let failed = 0;
  let error: string | undefined;

  for (const file of files) {
    const source = getParentFolderId(file) ?? currentFolderId;
    if (!source) failed++;
    else groups.set(source, [...(groups.get(source) ?? []), file.id]);
  }

  for (const [currentParentId, fileIds] of groups) {
    if (currentParentId === newParentId) continue;
    try {
      const response = await fetch("/api/files/bulk-move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileIds, currentParentId, newParentId }),
      });
      const result: { failed?: number; error?: string } = await response.json();
      if (!response.ok) {
        failed += fileIds.length;
        error ??= result.error;
      } else {
        failed += result.failed ?? 0;
      }
    } catch {
      failed += fileIds.length;
    }
  }

  return { failed, error };
}
