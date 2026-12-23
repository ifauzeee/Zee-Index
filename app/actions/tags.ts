"use server";

import { kv } from "@/lib/kv";
import { revalidateTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { getVerifiedSession } from "@/lib/verified-session";
import { getViewerRestriction } from "@/lib/viewer-access";

const TAGS_PREFIX = "zee_tags:";
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_TAG_LEN = 64;
const MAX_TAGS = 32;

/**
 * Tags are reachable as server actions by anyone, so every call re-checks the
 * session, the file id format and the caller's access to that file before it
 * touches KV. Without this an anonymous caller could write arbitrary
 * `zee_tags:*` keys and grow them without a limit (security report 1).
 * Tags are shared by everyone, so only editors and admins may change them.
 */
async function assertTagAccess(fileId: string, write = false) {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (!session?.user?.email) throw new Error(t("accessDenied"));
  if (write && !["ADMIN", "EDITOR"].includes(session.user.role ?? "")) {
    throw new Error(t("accessDenied"));
  }
  if (!FILE_ID_RE.test(fileId)) throw new Error(t("invalidInput"));
  const isRestricted = await getViewerRestriction(session);
  if (await isRestricted(fileId)) {
    throw new Error(t("accessDenied"));
  }
  return t;
}

export async function getTags(fileId: string) {
  await assertTagAccess(fileId);
  const tags = await kv.smembers(`${TAGS_PREFIX}${fileId}`);
  return { tags: tags || [] };
}

export async function addTag(fileId: string, tag: string) {
  const t = await assertTagAccess(fileId, true);
  const clean = tag.trim();
  if (!clean || clean.length > MAX_TAG_LEN) throw new Error(t("invalidInput"));

  const key = `${TAGS_PREFIX}${fileId}`;
  if ((await kv.scard(key)) >= MAX_TAGS) throw new Error(t("tagLimit"));
  await kv.sadd(key, clean);

  revalidateTag(`tags:${fileId}`, "max");
  return { success: true };
}

export async function removeTag(fileId: string, tag: string) {
  await assertTagAccess(fileId, true);
  const clean = tag.trim();
  if (!clean) return { success: true };

  await kv.srem(`${TAGS_PREFIX}${fileId}`, clean);

  revalidateTag(`tags:${fileId}`, "max");
  return { success: true };
}
