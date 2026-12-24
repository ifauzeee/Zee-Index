import { kv } from "@/lib/kv";
import type { FileRequestLink } from "@/lib/link-payloads";
import { normalizeLocalStorageId } from "@/lib/storage/local";

/** A subfolder must be a single plain segment, never `.` or `..`. */
export function isAllowedUploadSubfolder(subfolder: string): boolean {
  const trimmed = subfolder.trim();
  if (!trimmed) return false;
  return trimmed !== "." && trimmed !== "..";
}

/**
 * True when the folder an upload URL points at is the requested folder or a
 * descendant of it. Both sides are normalized first so a `..` segment cannot
 * claim to be inside the request folder while resolving outside it.
 */
export function isUploadTargetWithinRequest(
  uploadFolderId: string,
  requestFolderId: string,
): boolean {
  const upload = normalizeLocalStorageId(uploadFolderId);
  const request = normalizeLocalStorageId(requestFolderId);

  if (upload === null || request === null) return false;
  return upload === request || upload.startsWith(`${request}/`);
}

const MAX_SUBFOLDERS_PER_REQUEST = 50;
const subfoldersKey = (token: string) => `file-request:subfolders:${token}`;

/** Remember a subfolder of this link. False once the link has too many. */
export async function registerSubfolder(
  request: FileRequestLink,
  name: string,
): Promise<boolean> {
  const key = subfoldersKey(request.token);
  if (await kv.sismember(key, name)) return true;
  await kv.sadd(key, name);
  await kv.expire(
    key,
    Math.max(1, Math.ceil((request.expiresAt - Date.now()) / 1000)),
  );
  if ((await kv.scard(key)) <= MAX_SUBFOLDERS_PER_REQUEST) return true;
  await kv.srem(key, name);
  return false;
}

/** The chunk URL is client-supplied, so it may only name a known subfolder. */
export async function isRegisteredTarget(
  request: FileRequestLink,
  uploadFolderId: string,
): Promise<boolean> {
  const upload = normalizeLocalStorageId(uploadFolderId);
  const root = normalizeLocalStorageId(request.folderId);
  if (upload === null || root === null) return false;
  if (upload === root) return true;
  const name = upload.slice(root.length).replace(/^\//, "");
  return (await kv.sismember(subfoldersKey(request.token), name)) === 1;
}
