"use server";

import { durableDb } from "@/lib/durable-data";
import { getVerifiedSession } from "@/lib/verified-session";
import { getFileDetailsFromDrive, DriveFile } from "@/lib/drive";
import { z } from "zod";
import { revalidateTag } from "next/cache";
import { getTranslations } from "next-intl/server";
import { getViewerRestriction } from "@/lib/viewer-access";

const PINNED_BATCH_SIZE = 10;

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

const pinSchema = z.object({
  folderId: z.string().min(1),
});

export async function getPinnedFolders() {
  const { pinnedFolder } = await durableDb();
  const pins = await pinnedFolder.findMany({ orderBy: { createdAt: "asc" } });
  const pinnedIds = pins.map((pin) => pin.folderId);

  if (pinnedIds.length === 0) {
    return [];
  }

  const isRestricted = await getViewerRestriction(await getVerifiedSession());
  const results = await batchDriveFetch(
    pinnedIds,
    PINNED_BATCH_SIZE,
    async (id) => {
      const detail = await getFileDetailsFromDrive(id);
      if (!detail) {
        await pinnedFolder.deleteMany({ where: { folderId: id } });
        return null;
      }
      return (await isRestricted(id)) ? null : detail;
    },
  );

  const pinnedFolders = results.filter(
    (file): file is DriveFile =>
      file !== null && !file.trashed && file.isFolder,
  );

  return pinnedFolders;
}

export async function addPin(folderId: string) {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (session?.user?.role !== "ADMIN") {
    throw new Error(t("unauthorized"));
  }

  const validation = pinSchema.safeParse({ folderId });
  if (!validation.success) {
    throw new Error(t("invalidInput"));
  }

  await (
    await durableDb()
  ).pinnedFolder.createMany({
    data: [{ folderId: validation.data.folderId }],
    skipDuplicates: true,
  });
  revalidateTag("pinned", "max");

  return { success: true, message: t("folderPinned") };
}

export async function removePin(folderId: string) {
  const t = await getTranslations("ServerActions");
  const session = await getVerifiedSession();
  if (session?.user?.role !== "ADMIN") {
    throw new Error(t("unauthorized"));
  }

  if (!folderId) {
    throw new Error(t("folderIdRequired"));
  }

  await (await durableDb()).pinnedFolder.deleteMany({ where: { folderId } });
  revalidateTag("pinned", "max");

  return { success: true, message: t("pinRemoved") };
}
