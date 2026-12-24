"use client";

import { useAppPathname } from "@/hooks/useAppPathname";
import { useRootFolderId } from "@/components/providers/RootFolderProvider";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { useAppStore } from "@/lib/store";
import { useUser } from "@/hooks/useUser";
import { useScrollLock } from "@/hooks/useScrollLock";
import { fetchFolderPathApi } from "@/hooks/useFileFetching";
import type { DriveFile } from "@/lib/drive";
import { bulkMove } from "@/lib/bulk-move";
import { RequestError } from "@/lib/errors";
import { fetchWholeFolder } from "@/lib/fetch-folder";
import { parseManualDrivesFromEnv } from "@/lib/manual-drives";
import type {
  FlatTree,
  FolderNode,
  ManualDrive,
  TreeContextType,
} from "./types";
import { logger } from "@/lib/logger";
import { attachChildren, forgetChildren, visibleLoadedFolders } from "./tree";

interface FolderPathItem {
  id: string;
  name: string;
}

interface DropPayload {
  type?: string;
  files?: Array<Pick<DriveFile, "id" | "parents">>;
  sourceFolderId?: string;
}

export function useSidebarController() {
  const router = useRouter();
  const pathname = useAppPathname();
  const queryClient = useQueryClient();
  const t = useTranslations("Sidebar");
  const tErr = useTranslations("FileErrors");
  const locale = useLocale();

  const isSidebarOpen = useAppStore((state) => state.isSidebarOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const currentFolderId = useAppStore((state) => state.currentFolderId);
  const user = useUser();
  const shareToken = useAppStore((state) => state.shareToken);
  const setNavigatingId = useAppStore((state) => state.setNavigatingId);
  const isAuthHealthy = useAppStore((state) => state.isGoogleAuthHealthy);
  const refreshKey = useAppStore((state) => state.refreshKey);
  const setAuthHealth = useAppStore((state) => state.setGoogleAuthHealth);

  const [mounted, setMounted] = useState(false);
  const [dbDrives, setDbDrives] = useState<ManualDrive[]>([]);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const touchStartRef = useRef<number | null>(null);

  const canEdit =
    (user?.role === "ADMIN" || user?.role === "EDITOR") && !user?.isGuest;
  const rootFolderId = useRootFolderId();

  const [tree, setTree] = useState<FlatTree>({
    [rootFolderId]: {
      id: rootFolderId,
      name: "Google Drive",
      parentId: null,
      childIds: [],
      isExpanded: true,
      isFolder: true,
      hasLoaded: false,
      isProtected: false,
      isLoading: false,
    },
  });

  const treeRef = useRef(tree);

  useEffect(() => {
    treeRef.current = tree;
  }, [tree]);

  useEffect(() => {
    setTree((prev) => ({
      ...prev,
      [rootFolderId]: {
        ...prev[rootFolderId],
        name: "Google Drive",
      },
    }));
  }, [rootFolderId]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setNavigatingId(null);
  }, [pathname, setNavigatingId]);

  const checkAuthAndDrives = useCallback(
    async (notify: boolean) => {
      try {
        const [drivesRes, authRes] = await Promise.all([
          fetch("/api/manual-drives"),
          fetch("/api/auth/status"),
        ]);

        const authData = await authRes.json();

        if (authData.status !== "healthy") {
          setAuthHealth(
            false,
            authData.error || t("googleAuthError"),
            authData.code,
          );
          setDbDrives([]);

          if (
            notify &&
            (authData.status === "unhealthy" ||
              authData.status === "not_configured")
          ) {
            useAppStore.getState().addToast({
              message: authData.error || t("googleAuthError"),
              type: "error",
            });
          }
          return;
        }

        setAuthHealth(true);
        if (drivesRes.ok) {
          const data: ManualDrive[] = await drivesRes.json();
          setDbDrives(data);
        }
      } catch (error) {
        logger.error({ err: error }, "[Sidebar] Error checking auth or drives");
      }
    },
    [t, setAuthHealth],
  );

  useEffect(() => {
    if (mounted) checkAuthAndDrives(true);
  }, [mounted, checkAuthAndDrives]);

  // Bring the tree back once the connection recovers.
  useEffect(() => {
    if (!mounted || isAuthHealthy) return;
    const timer = setInterval(() => checkAuthAndDrives(false), 60_000);
    return () => clearInterval(timer);
  }, [mounted, isAuthHealthy, checkAuthAndDrives]);

  const allManualDrives = useMemo<ManualDrive[]>(() => {
    if (!isAuthHealthy) return [];

    const envDrives = parseManualDrivesFromEnv(
      process.env.NEXT_PUBLIC_MANUAL_DRIVES,
    );
    const dbIds = new Set(dbDrives.map((drive) => drive.id));
    const filteredEnvDrives = envDrives.filter((drive) => !dbIds.has(drive.id));
    return [...filteredEnvDrives, ...dbDrives];
  }, [dbDrives, isAuthHealthy]);

  useEffect(() => {
    const checkMobile = () => {
      const isMobileDevice = window.innerWidth < 1024;
      setIsMobile(isMobileDevice);
      if (isMobileDevice) {
        setSidebarOpen(false);
      }
    };

    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, [setSidebarOpen]);

  useScrollLock(isSidebarOpen && isMobile && !shareToken);

  const fetchSubfolders = useCallback(
    // Null means the folder could not be loaded, unlike an empty one.
    async (parentId: string): Promise<FolderNode[] | null> => {
      try {
        const files = await queryClient.fetchQuery<DriveFile[]>({
          queryKey: ["folder-contents", parentId],
          queryFn: () =>
            fetchWholeFolder(parentId).catch((error: unknown) => {
              if (
                error instanceof RequestError &&
                (error.status === 401 || error.status === 403)
              ) {
                return [];
              }
              throw error;
            }),
          staleTime: 60 * 1000,
        });

        return files.map((file) => ({
          id: file.id,
          name: file.name,
          parentId,
          childIds: [],
          isExpanded: false,
          isLoading: false,
          isProtected: file.isProtected ?? false,
          isFolder: file.isFolder,
          hasLoaded: false,
        }));
      } catch (error) {
        logger.error(
          { err: error },
          "[Sidebar] Failed to load folder children",
        );
        return null;
      }
    },
    [queryClient],
  );

  const toggleNode = useCallback(
    async (nodeId: string) => {
      const node = treeRef.current[nodeId];
      if (!node || !node.isFolder) {
        return;
      }

      const needsToLoad = node.childIds.length === 0 && !node.hasLoaded;
      if (!needsToLoad) {
        setTree((prev) => ({
          ...prev,
          [nodeId]: { ...prev[nodeId], isExpanded: !prev[nodeId].isExpanded },
        }));
        return;
      }

      setTree((prev) => ({
        ...prev,
        [nodeId]: { ...prev[nodeId], isLoading: true },
      }));

      const children = await fetchSubfolders(nodeId);
      setTree((prev) => {
        const next = children ? attachChildren(prev, nodeId, children) : prev;
        return {
          ...next,
          [nodeId]: {
            ...next[nodeId],
            isLoading: false,
            isExpanded: children !== null,
          },
        };
      });
    },
    [fetchSubfolders],
  );

  useEffect(() => {
    if (!mounted || !isAuthHealthy) {
      return;
    }

    const expandPath = async () => {
      try {
        let pathIds: string[] = [];

        if (currentFolderId && currentFolderId !== rootFolderId) {
          const pathData = await queryClient.fetchQuery({
            queryKey: ["folderPath", currentFolderId, shareToken, locale],
            queryFn: () =>
              fetchFolderPathApi(
                currentFolderId,
                shareToken,
                locale,
                tErr("fetchFolder"),
              ),
            staleTime: 5 * 60 * 1000,
          });
          if (Array.isArray(pathData)) {
            pathIds = pathData.map((pathItem: FolderPathItem) => pathItem.id);
          }
        }

        let nextTree = { ...treeRef.current };
        let stateChanged = false;

        for (const folderId of [rootFolderId, ...pathIds]) {
          const node = nextTree[folderId];
          if (!node) {
            if (folderId === rootFolderId) {
              continue;
            }
            break;
          }

          if (node.isFolder && !node.isExpanded) {
            nextTree[folderId] = { ...node, isExpanded: true };
            stateChanged = true;
          }

          if (node.isFolder && node.childIds.length === 0 && !node.hasLoaded) {
            const children = await fetchSubfolders(folderId);
            if (!children) break;
            nextTree = attachChildren(nextTree, folderId, children);
            stateChanged = true;
          }
        }

        if (stateChanged) {
          setTree(nextTree);
        }
      } catch (error) {
        logger.error({ err: error }, "[Sidebar] Error expanding tree");
      }
    };

    expandPath();
  }, [
    currentFolderId,
    mounted,
    rootFolderId,
    fetchSubfolders,
    queryClient,
    shareToken,
    locale,
    isAuthHealthy,
    tErr,
  ]);

  // Creating, moving or deleting items bumps refreshKey, once per file during
  // an upload, so wait for a quiet moment and reload what is on screen.
  const handledRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (handledRefreshKey.current === refreshKey) return;
    const timer = setTimeout(async () => {
      handledRefreshKey.current = refreshKey;
      await queryClient.invalidateQueries({ queryKey: ["folder-contents"] });
      const open = visibleLoadedFolders(treeRef.current, rootFolderId);
      const loaded = await Promise.all(open.map(fetchSubfolders));
      setTree((prev) =>
        open.reduce(
          (next, id, index) => {
            const children = loaded[index];
            return children ? attachChildren(next, id, children) : next;
          },
          forgetChildren(prev, open),
        ),
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [refreshKey, rootFolderId, queryClient, fetchSubfolders]);

  const handleTouchStart = (event: React.TouchEvent) => {
    touchStartRef.current = event.targetTouches[0].clientX;
  };

  const handleTouchEnd = (event: React.TouchEvent) => {
    if (!touchStartRef.current) {
      return;
    }

    const touchEnd = event.changedTouches[0].clientX;
    if (touchStartRef.current - touchEnd > 50) {
      setSidebarOpen(false);
    }
    touchStartRef.current = null;
  };

  const onNavigate = useCallback(
    (nodeId: string) => {
      const node = treeRef.current[nodeId];
      if (!node) {
        return;
      }

      let url = "";
      if (node.isFolder) {
        url =
          node.id === rootFolderId
            ? "/"
            : `/folder/${encodeURIComponent(node.id)}`;
        if (!node.isExpanded) {
          toggleNode(node.id);
        }
      } else {
        url = `/findpath?id=${node.id}`;
      }

      setNavigatingId(node.id);
      router.push(url);
      if (window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
    },
    [router, rootFolderId, setNavigatingId, setSidebarOpen, toggleNode],
  );

  const onDrop = useCallback(
    (event: React.DragEvent, targetFolderId: string) => {
      event.preventDefault();
      event.stopPropagation();
      setDragOverFolderId(null);

      let data: DropPayload;
      try {
        data = JSON.parse(
          event.dataTransfer.getData("application/json"),
        ) as DropPayload;
      } catch {
        return;
      }

      if (data.type !== "files" || !data.files) {
        return;
      }
      if (data.sourceFolderId === targetFolderId) {
        return;
      }

      const files = data.files;
      void bulkMove(files, targetFolderId, data.sourceFolderId).then(
        ({ failed, error }) => {
          const { addToast, triggerRefresh } = useAppStore.getState();
          if (failed > 0) {
            addToast({
              message: `${error ?? tErr("moveFailed")} (${failed}/${files.length})`,
              type: "error",
            });
          } else {
            addToast({ message: tErr("moveSuccess"), type: "success" });
          }
          if (failed < files.length) triggerRefresh();
        },
      );
    },
    [tErr],
  );

  const treeContextValue = useMemo<TreeContextType>(
    () => ({
      tree: isAuthHealthy ? tree : {},
      onToggle: toggleNode,
      onNavigate,
      onDrop,
      setDragOverFolderId,
      dragOverFolderId,
      canEdit,
      rootFolderId,
    }),
    [
      tree,
      toggleNode,
      onNavigate,
      onDrop,
      dragOverFolderId,
      canEdit,
      rootFolderId,
      isAuthHealthy,
    ],
  );

  return {
    mounted,
    shareToken,
    isSidebarOpen,
    setSidebarOpen,
    isMobile,
    allManualDrives,
    rootFolderId,
    treeContextValue,
    handleTouchStart,
    handleTouchEnd,
  };
}
