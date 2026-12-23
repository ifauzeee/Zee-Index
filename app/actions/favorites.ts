"use server";

import { getVerifiedSession } from "@/lib/verified-session";
import { db } from "@/lib/db";
import { durableDb } from "@/lib/durable-data";
import { DriveFile, getFileDetailsFromDrive } from "@/lib/drive";
import { revalidateTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { getViewerRestriction } from "@/lib/viewer-access";

const FAVORITES_MAX_ITEMS = 200;
const FAVORITES_BATCH_SIZE = 10;
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Process items in sequential batches with concurrent execution per batch. */
async function batchDriveFetch<T>(
  items: string[],
  batchSize: number,
  fn: (id: string) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(fn));
    results.push(...batchResults);
  }
  return results;
}

export async function getFavorites() {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (!session?.user?.email) {
    throw new Error(t("accessDenied"));
  }

  const { email } = session.user;
  const favorites = await (
    await durableDb()
  ).favorite.findMany({
    where: { email },
    orderBy: { createdAt: "asc" },
    // Cap to prevent runaway Drive API usage
    take: FAVORITES_MAX_ITEMS,
  });
  const favoriteIds = favorites.map((favorite) => favorite.fileId);

  if (favoriteIds.length === 0) {
    return [];
  }

  const isRestricted = await getViewerRestriction(session);
  const [results, allProtectedFolders, isPrivFolder] = await Promise.all([
    // Fetch file details in concurrent batches to avoid rate-limit spikes
    batchDriveFetch(favoriteIds, FAVORITES_BATCH_SIZE, async (id) => {
      const detail = await getFileDetailsFromDrive(id);
      if (!detail) {
        await db.favorite.deleteMany({ where: { email, fileId: id } });
        return null;
      }
      // Access can be lost after the file was added.
      return (await isRestricted(id)) ? null : detail;
    }),
    db.protectedFolder
      .findMany({ select: { folderId: true } })
      .then((res: { folderId: string }[]) => {
        const map: Record<string, boolean> = {};
        res.forEach((r: { folderId: string }) => (map[r.folderId] = true));
        return map;
      }),
    import("@/lib/auth").then((m) => m.isPrivateFolder),
  ]);

  const allFiles: DriveFile[] = results.filter(
    (file: DriveFile | null): file is DriveFile =>
      file !== null && !file.trashed,
  );

  const validFiles = allFiles.map((file) => {
    const fileId = file.id;
    const isProt = !!allProtectedFolders[fileId];
    const isPriv = isPrivFolder(fileId);
    return {
      ...file,
      isFolder: file.mimeType === "application/vnd.google-apps.folder",
      isProtected: isProt || isPriv,
    };
  });

  return validFiles;
}

export async function addFavorite(fileId: string) {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (!session?.user?.email) {
    throw new Error(t("accessDenied"));
  }

  if (!FILE_ID_RE.test(fileId)) {
    throw new Error(t("invalidInput"));
  }

  const { email } = session.user;
  await durableDb();
  // Same cap as the read path: without it the list grows forever.
  if ((await db.favorite.count({ where: { email } })) >= FAVORITES_MAX_ITEMS) {
    throw new Error(t("favoritesLimit"));
  }
  const isRestricted = await getViewerRestriction(session);
  if (await isRestricted(fileId)) {
    throw new Error(t("accessDenied"));
  }
  await db.favorite.createMany({
    data: [{ email, fileId }],
    skipDuplicates: true,
  });
  revalidateTag(`favorites`, "max");

  return { success: true, message: t("addedToFavorites") };
}

export async function removeFavorite(fileId: string) {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (!session?.user?.email) {
    throw new Error(t("accessDenied"));
  }

  if (!FILE_ID_RE.test(fileId)) {
    throw new Error(t("invalidInput"));
  }

  await (
    await durableDb()
  ).favorite.deleteMany({ where: { email: session.user.email, fileId } });
  revalidateTag(`favorites`, "max");

  return { success: true, message: t("removedFromFavorites") };
}
