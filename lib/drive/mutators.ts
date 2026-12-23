import { getAccessToken } from "./auth";
import { runLimited } from "./batch";
import { fetchWithRetry } from "./client";
import { getFileDetailsFromDrive } from "./fetchers";
import { logger } from "@/lib/logger";
import { assertDriveId } from "@/lib/drive/ids";
import { GOOGLE_DRIVE_API_BASE_URL } from "@/lib/constants";

const MAX_CONCURRENT = 10;

export interface ChangedFile {
  id: string;
  name?: string;
  parents?: string[];
}

export interface MutationResult {
  done: ChangedFile[];
  /** Ids Google refused to change. The caller has to report these. */
  failed: string[];
}

async function changeFiles(
  fileId: string | string[],
  change: (id: string, accessToken: string) => Promise<ChangedFile>,
): Promise<MutationResult> {
  const ids = Array.isArray(fileId) ? fileId : [fileId];
  ids.forEach(assertDriveId);
  const accessToken = await getAccessToken();

  const result: MutationResult = { done: [], failed: [] };
  await runLimited(ids, MAX_CONCURRENT, async (id) => {
    try {
      result.done.push(await change(id, accessToken));
    } catch (err) {
      logger.error({ err, fileId: id }, "[Drive] Failed to change a file");
      result.failed.push(id);
    }
  });
  return result;
}

function setTrashed(fileId: string | string[], trashed: boolean) {
  return changeFiles(fileId, async (id, accessToken) => {
    const response = await fetchWithRetry(
      `${GOOGLE_DRIVE_API_BASE_URL}/files/${id}?supportsAllDrives=true&fields=id,name,parents`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ trashed }),
      },
    );
    if (!response.ok) {
      throw new Error(`Google Drive answered ${response.status}`);
    }
    return (await response.json()) as ChangedFile;
  });
}

/** Moves files to the Drive trash, where an admin can restore them. */
export function moveToTrash(fileId: string | string[]) {
  return setTrashed(fileId, true);
}

export function restoreTrash(fileId: string | string[]) {
  return setTrashed(fileId, false);
}

export function deleteForever(fileId: string | string[]) {
  return changeFiles(fileId, async (id, accessToken) => {
    // The answer to DELETE is empty, so read the name for the log first.
    const details = await getFileDetailsFromDrive(id, {
      includeTrashed: true,
    });
    const response = await fetchWithRetry(
      `${GOOGLE_DRIVE_API_BASE_URL}/files/${id}?supportsAllDrives=true`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    // 404: already gone, for example when a retry follows a lost answer.
    if (!response.ok && response.status !== 404) {
      throw new Error(`Google Drive answered ${response.status}`);
    }
    return { id, name: details?.name, parents: details?.parents };
  });
}
