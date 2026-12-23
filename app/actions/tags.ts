"use server";

import { durableDb } from "@/lib/durable-data";
import { revalidateTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { getVerifiedSession } from "@/lib/verified-session";
import { getViewerRestriction } from "@/lib/viewer-access";

const FILE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_TAG_LEN = 64;
const MAX_TAGS = 32;

/**
 * Tags are reachable as server actions by anyone, so every call re-checks the
 * session, the file id format and the caller's access to that file before it
 * touches the database. Without this an anonymous caller could store tags
 * without a limit (security report 1).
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
  const rows = await (
    await durableDb()
  ).fileTag.findMany({ where: { fileId }, orderBy: { createdAt: "asc" } });
  return { tags: rows.map((row) => row.tag) };
}

export async function addTag(fileId: string, tag: string) {
  const t = await assertTagAccess(fileId, true);
  const clean = tag.trim();
  if (!clean || clean.length > MAX_TAG_LEN) throw new Error(t("invalidInput"));

  const { fileTag } = await durableDb();
  if ((await fileTag.count({ where: { fileId } })) >= MAX_TAGS) {
    throw new Error(t("tagLimit"));
  }
  await fileTag.createMany({
    data: [{ fileId, tag: clean }],
    skipDuplicates: true,
  });

  revalidateTag(`tags:${fileId}`, "max");
  return { success: true };
}

export async function removeTag(fileId: string, tag: string) {
  await assertTagAccess(fileId, true);
  const clean = tag.trim();
  if (!clean) return { success: true };

  await (
    await durableDb()
  ).fileTag.deleteMany({ where: { fileId, tag: clean } });

  revalidateTag(`tags:${fileId}`, "max");
  return { success: true };
}
