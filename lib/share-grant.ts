import { headers } from "next/headers";
import { jwtVerify } from "jose";
import type { Session } from "next-auth";
import type { ShareLink } from "@prisma/client";
import { db } from "@/lib/db";
import { kv } from "@/lib/kv";
import { getClientIp } from "@/lib/client-ip";
import { REDIS_KEYS } from "@/lib/constants";
import { parseShareCollectionItems } from "@/lib/link-payloads";

/**
 * A share link grants access to what was shared, and nothing else (Z2-04):
 * the shared file, the shared folder and everything below it, or each item
 * of a shared collection. Grants travel through isAccessRestricted as
 * `share:<id>` entries in allowedTokens, which it honors for the item and
 * its descendants even when they sit in a protected folder.
 */

const SHARE_GRANT_PREFIX = "share:";

export function shareGrantToken(itemId: string): string {
  return `${SHARE_GRANT_PREFIX}${itemId}`;
}

export function isShareGrantFor(allowedTokens: string[], id: string): boolean {
  return allowedTokens.includes(shareGrantToken(id));
}

/** Item ids granted by share links among `allowedTokens`. */
export function sharedItemIds(allowedTokens: string[]): string[] {
  return allowedTokens
    .filter((t) => t.startsWith(SHARE_GRANT_PREFIX))
    .map((t) => t.slice(SHARE_GRANT_PREFIX.length));
}

/**
 * Item id a stored share path points at. Paths are `/folder/<id>` for a
 * folder and `/folder/<parent>/file/<id>/<slug>` for a file; links created
 * before grants existed carry no separate id, so this is how they keep
 * working.
 */
export function idFromSharePath(sharePath: string): string | null {
  const match = sharePath.match(/^\/folder\/(.+)$/);
  if (!match) return null;
  const rest = match[1];

  const fileMarker = rest.indexOf("/file/");
  if (fileMarker === -1) return safeDecode(rest);

  const afterMarker = rest.slice(fileMarker + "/file/".length);
  const slugStart = afterMarker.lastIndexOf("/");
  const fileId =
    slugStart === -1 ? afterMarker : afterMarker.slice(0, slugStart);
  return fileId ? safeDecode(fileId) : null;
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export type ShareGrantResult =
  | { ok: true; record: ShareLink; itemIds: string[] }
  | {
      ok: false;
      reason: "invalid" | "revoked" | "max_uses" | "login_required";
    };

/**
 * The link id inside a share token, or null when the signature is wrong. The
 * token's own expiry is ignored: admins can change it, so only the date in
 * the database counts.
 */
export async function readShareTokenId(
  shareToken: string,
): Promise<string | null> {
  const shareSecret = process.env.SHARE_SECRET_KEY;
  if (!shareSecret || shareSecret.length < 32) return null;
  try {
    const { payload } = await jwtVerify(
      shareToken,
      new TextEncoder().encode(shareSecret),
      { currentDate: new Date(0) },
    );
    return typeof payload.jti === "string" ? payload.jti : null;
  } catch {
    return null;
  }
}

type ActiveShareLink =
  | { ok: true; record: ShareLink }
  | { ok: false; reason: "invalid" | "revoked" };

/** The link behind a token, unless it is unknown, revoked or expired. */
export async function findActiveShareLink(
  shareToken: string,
): Promise<ActiveShareLink> {
  const jti = await readShareTokenId(shareToken);
  if (!jti) return { ok: false, reason: "invalid" };

  const record = await db.shareLink.findUnique({ where: { jti } });
  if (!record || record.revokedAt) return { ok: false, reason: "revoked" };
  if (record.expiresAt.getTime() <= Date.now()) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, record };
}

/** Guests have a session but no account, so they do not count as signed in. */
export function hasAccount(session: Session | null): boolean {
  return !!session && !session.user?.isGuest && session.user?.role !== "GUEST";
}

/** Validate a share token and work out which items it opens. */
export async function resolveShareGrant(
  shareToken: string,
  session: Session | null,
): Promise<ShareGrantResult> {
  const active = await findActiveShareLink(shareToken);
  if (!active.ok) return active;
  const { record } = active;

  if (
    record.maxUses !== null &&
    record.views >= record.maxUses &&
    !(await isCountedViewer(record.jti, session))
  ) {
    return { ok: false, reason: "max_uses" };
  }
  if (record.loginRequired && !hasAccount(session)) {
    return { ok: false, reason: "login_required" };
  }

  let itemIds: string[];
  if (record.isCollection) {
    const items = await getShareCollectionItems(record);
    itemIds = (items ?? []).map((item) => item.id);
  } else {
    const id = idFromSharePath(record.path);
    itemIds = id ? [id] : [];
  }

  return { ok: true, record, itemIds };
}

/** Files of a shared collection, or null when they are gone. */
export async function getShareCollectionItems(
  record: Pick<ShareLink, "jti" | "items">,
) {
  return parseShareCollectionItems(
    // Links created before the `items` column existed keep them in Redis.
    record.items ?? (await kv.get(`${REDIS_KEYS.SHARE_ITEMS}${record.jti}`)),
  );
}

/** `share:<id>` tokens for a request's `share_token`, or [] when it grants nothing. */
export async function shareGrantTokens(
  shareToken: string | null | undefined,
  session: Session | null,
): Promise<string[]> {
  if (!shareToken) return [];
  const grant = await resolveShareGrant(shareToken, session);
  return grant.ok ? grant.itemIds.map(shareGrantToken) : [];
}

const VIEW_DEDUPE_SECONDS = 600;

const countedViewKey = (jti: string, viewerKey: string) =>
  `share:counted:${jti}:${viewerKey}`;

/** Whether this visitor's use was already counted in the current window. */
async function isCountedViewer(
  jti: string,
  session: Session | null,
): Promise<boolean> {
  try {
    const viewerKey = session?.user?.email || getClientIp(await headers());
    return !!(await kv.get(countedViewKey(jti, viewerKey)));
  } catch {
    return false;
  }
}

type ShareViewResult = "counted" | "already_counted" | "limit_reached";

/**
 * Count one use of a share link per viewer per 10 minutes, on the server.
 * maxUses used to rely on the client calling /api/share/track, and range
 * requests and local/provider downloads were never counted (Z2-04).
 *
 * The increment is conditional in SQL so two requests that both passed the
 * earlier `views < maxUses` check cannot exceed the limit together: only one
 * of them updates a row, the other is told the link is used up.
 */
export async function recordShareView(
  jti: string,
  viewerKey: string,
): Promise<ShareViewResult> {
  const dedupeKey = `share:viewed:${jti}:${viewerKey}`;
  // One atomic command, so the marker can never be left without a TTL.
  if (!(await kv.acquireLock(dedupeKey, "1", VIEW_DEDUPE_SECONDS))) {
    return "already_counted";
  }

  const affected = await db.$executeRaw`
    UPDATE "ShareLink"
    SET "views" = "views" + 1
    WHERE "jti" = ${jti}
      AND "revokedAt" IS NULL
      AND ("maxUses" IS NULL OR "views" < "maxUses")
  `;

  if (affected !== 1) return "limit_reached";
  await kv.set(countedViewKey(jti, viewerKey), true, {
    ex: VIEW_DEDUPE_SECONDS,
  });
  return "counted";
}
