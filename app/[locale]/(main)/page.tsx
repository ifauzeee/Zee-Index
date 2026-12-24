import { redirect } from "next/navigation";
import FileBrowser from "@/components/file-browser/FileBrowser";
import { listAllFiles } from "@/lib/storage";
import { ZeeFile } from "@/types/storage";
import { getRootFolderId } from "@/lib/config";
import { logger } from "@/lib/logger";
import { getActiveProvider } from "@/lib/storage/providers";

export const dynamic = "force-dynamic";

type ProtectedFolderMap = Record<string, boolean>;

export default async function Home({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const rootId = (await getRootFolderId()) || "virtual-root";

  const [isProtected, isPrivateFolder, db] = await Promise.all([
    import("@/lib/auth").then((m) => m.isProtected),
    import("@/lib/auth").then((m) => m.isPrivateFolder),
    import("@/lib/db").then((m) => m.db),
  ]);

  const provider = getActiveProvider();
  const hasLocalStorage =
    process.env.NEXT_PUBLIC_ENABLE_LOCAL_STORAGE === "true" &&
    !!process.env.LOCAL_STORAGE_PATH;
  const preferred = process.env.DEFAULT_STORAGE?.trim().toLowerCase();
  const defaultSource =
    preferred === "gd" || preferred === "google-drive"
      ? rootId !== "virtual-root" && rootId
      : preferred === "local"
        ? hasLocalStorage && "local-storage:"
        : preferred === provider?.source && provider?.rootId;
  // The folder page applies the access rules of whichever source this is.
  if (defaultSource) {
    const { locale } = await params;
    redirect(`/${locale}/folder/${encodeURIComponent(defaultSource)}`);
  }

  const showVirtualRoot =
    rootId === "virtual-root" || !!provider || hasLocalStorage;
  const initialFolderId = showVirtualRoot ? "virtual-root" : rootId;

  let initialFiles: ZeeFile[] | undefined;
  let initialNextPageToken: string | null = null;

  const isLocked =
    initialFolderId !== "virtual-root" &&
    ((await isProtected(initialFolderId)) || isPrivateFolder(initialFolderId));

  if (!isLocked) {
    try {
      const [data, allProtectedFolders] = await Promise.all([
        listAllFiles({
          folderId: initialFolderId,
          pageToken: null,
          pageSize: 50,
          useCache: true,
        }),
        db.protectedFolder
          .findMany({ select: { folderId: true } })
          .then((res: { folderId: string }[]) => {
            const map: ProtectedFolderMap = {};
            res.forEach((entry) => {
              map[entry.folderId] = true;
            });
            return map;
          }),
      ]);

      initialFiles = data.files.map((f) => {
        const isProt = !!allProtectedFolders[f.id];
        const isPriv = isPrivateFolder(f.id);
        return {
          ...f,
          isProtected: isProt || isPriv,
        };
      });
      initialNextPageToken = data.nextPageToken;
    } catch (e) {
      logger.error({ err: e }, "ISR Root fetch error");
      initialFiles = [];
    }
  }

  return (
    <FileBrowser
      initialFolderId={initialFolderId}
      initialFiles={initialFiles}
      initialNextPageToken={initialNextPageToken}
    />
  );
}
