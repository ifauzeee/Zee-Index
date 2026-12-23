import { kv } from "@/lib/kv";

const KEY_PREFIX = "zee-index:drive-upload:";
const SCHEME = "drive-upload://";
// Google keeps a resumable session for one week.
const TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Keeps Google's upload address on the server and returns an opaque one for
 * the client. The real address works as a credential, so it must not reach
 * URLs or proxy logs, and a client must not be able to choose it.
 */
export async function createDriveUploadUrl(
  googleUrl: string | null,
  owner: string,
): Promise<string> {
  if (!googleUrl) throw new Error("Google Drive returned no upload address.");
  const id = crypto.randomUUID();
  await kv.set(
    `${KEY_PREFIX}${id}`,
    { url: googleUrl, owner },
    { ex: TTL_SECONDS },
  );
  return `${SCHEME}${id}`;
}

/** Google's address for `uploadUrl`, or null when it is not this owner's. */
export async function resolveDriveUploadUrl(
  uploadUrl: string,
  owner: string,
): Promise<string | null> {
  if (!uploadUrl.startsWith(SCHEME)) return null;
  const session = await kv.get<{ url: string; owner: string }>(
    `${KEY_PREFIX}${uploadUrl.slice(SCHEME.length)}`,
  );
  return session?.owner === owner ? session.url : null;
}
