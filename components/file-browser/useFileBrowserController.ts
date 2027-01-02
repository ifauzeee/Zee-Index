"use client";

import { useAppPathname } from "@/hooks/useAppPathname";
import { useRootFolderId } from "@/components/providers/RootFolderProvider";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations, useLocale } from "next-intl";
import { useApiError } from "@/hooks/useApiError";
import type { DriveFile } from "@/lib/drive";
import type { UploadStart } from "@/components/modals/UploadModal";
import { buildDownloadUrl, getFileType, triggerDownload } from "@/lib/utils";
import { useAppStore } from "@/lib/store";
import { useFileActions } from "@/hooks/useFileActions";
import { useUser } from "@/hooks/useUser";
import { useFavoritesQuery } from "@/hooks/useFavorites";
import { useFileFetching } from "@/hooks/useFileFetching";
import { useUpload } from "@/hooks/useUpload";
import { useDragAndDrop } from "@/hooks/useDragAndDrop";
import { useGallery } from "@/hooks/useGallery";
import { getErrorMessage } from "@/lib/errors";
import type {
  BrowserFile,
  FileBrowserActionEvent,
} from "@/components/file-browser/views/types";
import { useShareExpiryRedirect } from "@/hooks/useShareExpiryRedirect";
import { logger } from "@/lib/logger";
import { getItemHref } from "@/lib/file-location";

export interface FileBrowserProps {
  initialFolderId?: string;
  initialFolderPath?: { id: string; name: string }[];
  initialFiles?: DriveFile[];
  initialNextPageToken?: string | null;
}

export function useFileBrowserController({
  initialFolderId,
  initialFolderPath,
  initialFiles,
  initialNextPageToken,
}: FileBrowserProps) {
  const rootFolderId = useRootFolderId();
  const router = useRouter();
  const pathname = useAppPathname();
  const searchParams = useSearchParams();
  const { status: sessionStatus } = useSession();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const t = useTranslations("FileBrowser");
  const apiError = useApiError();

  const [authTarget, setAuthTarget] = useState<{
    isLocked: boolean;
    folderId: string;
    folderName: string;
  }>({ isLocked: false, folderId: "", folderName: "" });
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [isFileRequestModalOpen, setIsFileRequestModalOpen] = useState(false);
  const [imageEditorFile, setImageEditorFile] = useState<DriveFile | null>(
    null,
  );
  const [showHistory, setShowHistory] = useState(false);
  const [uploadStart, setUploadStart] = useState<UploadStart>();
  const [emptyContextMenu, setEmptyContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const sort = useAppStore((state) => state.sort);
  const setSort = useAppStore((state) => state.setSort);
  const isBulkMode = useAppStore((state) => state.isBulkMode);
  const setBulkMode = useAppStore((state) => state.setBulkMode);
  const toggleSelection = useAppStore((state) => state.toggleSelection);
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  const refreshKey = useAppStore((state) => state.refreshKey);
  const addToast = useAppStore((state) => state.addToast);
  const folderTokens = useAppStore((state) => state.folderTokens);
  const setFolderToken = useAppStore((state) => state.setFolderToken);
  const user = useUser();
  const shareToken = useAppStore((state) => state.shareToken);
  const setShareToken = useAppStore((state) => state.setShareToken);
  const { data: favoriteFiles = [] } = useFavoritesQuery();
  const favorites = useMemo(
    () => favoriteFiles.map((f) => f.id),
    [favoriteFiles],
  );
  const detailsFile = useAppStore((state) => state.detailsFile);
  const setDetailsFile = useAppStore((state) => state.setDetailsFile);
  const setCurrentFolderId = useAppStore((state) => state.setCurrentFolderId);
  const playAudio = useAppStore((state) => state.playAudio);
  const navigatingId = useAppStore((state) => state.navigatingId);
  const setNavigatingId = useAppStore((state) => state.setNavigatingId);
  const setCurrentFileId = useAppStore((state) => state.setCurrentFileId);
  const checkLocalStorageAuth = useAppStore(
    (state) => state.checkLocalStorageAuth,
  );
  const unlockLocalStorage = useAppStore((state) => state.unlockLocalStorage);

  const {
    files,
    history,
    isLoading,
    isFetchingNextPage,
    fetchNextPage,
    nextPageToken,
    currentFolderId,
    authModalInfo,
    error,
  } = useFileFetching({
    initialFolderId,
    initialFolderPath,
    initialFiles,
    initialNextPageToken,
    shareToken,
    folderTokens,
    addToast,
    router,
    refreshKey,
    locale,
  });

  useEffect(() => {
    if (currentFolderId) {
      setCurrentFolderId(currentFolderId);
    }
  }, [currentFolderId, setCurrentFolderId]);

  useEffect(() => {
    setNavigatingId(null);
    setCurrentFileId(null);
  }, [pathname, setNavigatingId, setCurrentFileId]);

  const isGuest = user?.isGuest === true;
  const isAdmin = user?.role === "ADMIN" && !isGuest;
  const isEditor = user?.role === "EDITOR" && !isGuest;
  const canEdit = (isAdmin || isEditor) && !isGuest;

  const upload = useUpload({
    currentFolderId,
    isAdmin: canEdit,
    triggerRefresh: useAppStore.getState().triggerRefresh,
  });

  const dragAndDrop = useDragAndDrop({
    isAdmin: canEdit,
    isBulkMode,
    selectedFiles: useAppStore.getState().selectedFiles,
    currentFolderId,
    triggerRefresh: useAppStore.getState().triggerRefresh,
    clearSelection: useAppStore.getState().clearSelection,
    addToast,
  });

  const fileActions = useFileActions(currentFolderId);
  const gallery = useGallery(files);

  const readmeFile = useMemo(() => {
    return files.find(
      (file) => file.name.toLowerCase() === "readme.md" && !file.trashed,
    );
  }, [files]);

  const sortedFiles = useMemo<BrowserFile[]>(() => {
    return [...files]
      .map((file) => ({ ...file, isFavorite: favorites.includes(file.id) }))
      .sort((a, b) => {
        const isAsc = sort.order === "asc" ? 1 : -1;
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
        if (sort.key === "name") {
          return a.name.localeCompare(b.name, "id", { numeric: true }) * isAsc;
        }
        if (sort.key === "size") {
          return (Number(a.size || 0) - Number(b.size || 0)) * isAsc;
        }
        return (
          (new Date(a.modifiedTime).getTime() -
            new Date(b.modifiedTime).getTime()) *
          isAsc
        );
      });
  }, [files, sort, favorites]);

  useEffect(() => {
    checkLocalStorageAuth();
  }, [checkLocalStorageAuth]);

  useEffect(() => {
    const currentShareToken = searchParams.get("share_token");
    setShareToken(currentShareToken || null);
  }, [searchParams, setShareToken]);

  useShareExpiryRedirect(shareToken);

  useEffect(() => {
    if (authModalInfo) {
      setAuthTarget({
        isLocked: true,
        folderId: authModalInfo.folderId,
        folderName: authModalInfo.folderName,
      });
      return;
    }

    setAuthTarget({ isLocked: false, folderId: "", folderName: "" });
  }, [authModalInfo]);

  const handleAuthSubmit = async (id: string, password: string) => {
    setIsAuthLoading(true);
    try {
      const response = await fetch("/api/auth/folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderId: authTarget.folderId, id, password }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(apiError(data, t("wrongCredentials")));
      }

      // The server set an httpOnly cookie; this copy stays in memory for
      // links opened outside the browser, such as VLC.
      setFolderToken(authTarget.folderId, data.token);
      addToast({ message: t("accessGranted"), type: "success" });
      setAuthTarget({ isLocked: false, folderId: "", folderName: "" });

      queryClient.invalidateQueries({
        queryKey: ["files", authTarget.folderId],
      });
    } catch (error: unknown) {
      addToast({
        message: getErrorMessage(error, t("wrongCredentials")),
        type: "error",
      });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleLocalAuthSubmit = async (password: string) => {
    setIsAuthLoading(true);
    try {
      const success = await unlockLocalStorage(password);
      if (success) {
        addToast({ message: t("accessGranted"), type: "success" });
        useAppStore.getState().triggerRefresh();
      }
      return success;
    } finally {
      setIsAuthLoading(false);
    }
  };

  // The token of the closest unlocked folder covers everything inside it.
  const unlockedFolder = [...history]
    .reverse()
    .find((folder) => folderTokens[folder.id]);
  const folderAccessToken = unlockedFolder
    ? folderTokens[unlockedFolder.id]
    : null;

  const handleItemClick = (file: BrowserFile) => {
    if (isBulkMode) {
      toggleSelection(file);
      return;
    }

    if (getFileType(file) === "audio") {
      playAudio({ ...file, ancestorIds: history.map((folder) => folder.id) });
      return;
    }

    let destinationUrl = getItemHref({ ...file, parents: [currentFolderId!] })!;

    if (shareToken) {
      destinationUrl += `?share_token=${shareToken}`;
    }

    setNavigatingId(file.id);
    router.push(destinationUrl);
  };

  const handlePrefetchFolder = useCallback(
    (folderId: string) => {
      const queryKey = ["files", folderId, shareToken, folderTokens[folderId]];

      const existingData = queryClient.getQueryState(queryKey);
      if (existingData?.fetchStatus === "fetching" || existingData?.data) {
        return;
      }
      if (existingData?.status === "error") {
        return;
      }

      let folderUrl = `/folder/${encodeURIComponent(folderId)}`;
      if (shareToken) {
        folderUrl += `?share_token=${shareToken}`;
      }
      router.prefetch(folderUrl);

      const fetchUrl = new URL(window.location.origin + "/api/files");
      fetchUrl.searchParams.append("folderId", folderId);
      if (shareToken) {
        fetchUrl.searchParams.append("share_token", shareToken);
      }

      queryClient
        .prefetchInfiniteQuery({
          queryKey,
          queryFn: async () => {
            const headers = new Headers({ "X-Prefetch": "1" });
            if (folderTokens[folderId]) {
              headers.append(
                "Authorization",
                `Bearer ${folderTokens[folderId]}`,
              );
            }

            const response = await fetch(fetchUrl.toString(), { headers });
            if (response.status === 401) {
              return null;
            }
            if (!response.ok) {
              throw new Error("Prefetch failed");
            }

            return response.json();
          },
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage?.nextPageToken || undefined,
        })
        .catch((err) =>
          logger.error({ err }, "[useFileBrowserController] Prefetch failed"),
        );
    },
    [router, shareToken, queryClient, folderTokens],
  );

  const prefetchItem = useCallback(
    (file: BrowserFile) => {
      if (file.isFolder) {
        if (file.isProtected && !folderTokens[file.id]) return;
        handlePrefetchFolder(file.id);
        return;
      }

      let destinationUrl = getItemHref({
        ...file,
        parents: [currentFolderId!],
      })!;
      if (shareToken) {
        destinationUrl += `?share_token=${shareToken}`;
      }
      router.prefetch(destinationUrl);
    },
    [handlePrefetchFolder, currentFolderId, shareToken, router, folderTokens],
  );

  // Every folder prefetch is a Drive request, so wait until the pointer rests
  // on an item instead of loading each one it passes.
  const prefetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const handlePrefetchItem = useCallback(
    (file: BrowserFile) => {
      clearTimeout(prefetchTimer.current);
      prefetchTimer.current = setTimeout(() => prefetchItem(file), 200);
    },
    [prefetchItem],
  );
  useEffect(() => () => clearTimeout(prefetchTimer.current), []);

  const handleContextMenuWrapper = useCallback(
    (event: { clientX: number; clientY: number }, file: BrowserFile) => {
      if (isBulkMode || shareToken) return;
      setActiveFileId(file.id);
      fileActions.handleContextMenu(event, file);
    },
    [isBulkMode, shareToken, fileActions],
  );

  const handleEmptyAreaContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (isBulkMode || shareToken) return;
      if (!canEdit) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      setEmptyContextMenu({ x: e.clientX, y: e.clientY });
    },
    [isBulkMode, shareToken, canEdit],
  );

  const openUploadModal = useCallback(
    (start?: UploadStart) => {
      setEmptyContextMenu(null);
      setUploadStart(start);
      upload.setIsUploadModalOpen(true);
    },
    [upload],
  );

  const handleQuickShare = (
    event: FileBrowserActionEvent,
    file: BrowserFile,
  ) => {
    event.stopPropagation();
    if (!isAdmin) return;
    fileActions.handleShare(file);
  };

  const handleQuickDownload = (
    file: BrowserFile,
    event?: FileBrowserActionEvent,
  ) => {
    if (event) {
      event.stopPropagation();
    }

    triggerDownload(
      buildDownloadUrl(file.id, {
        shareToken,
        accessToken: folderAccessToken,
      }),
    );
  };

  const handleBreadcrumbClick = (folderId: string) => {
    if (shareToken && folderId === rootFolderId) {
      return;
    }

    // The Drive root is not "/": the home page may list several sources.
    let folderUrl = `/folder/${encodeURIComponent(folderId)}`;
    if (shareToken) {
      folderUrl += `?share_token=${shareToken}`;
    }
    router.push(folderUrl);
  };

  const isCriticalAuthError = !!error?.code;

  const isLockedImmediate =
    !!authModalInfo || authTarget.isLocked || isCriticalAuthError;
  const shouldShowHeader = !isLockedImmediate && (!isLoading || refreshKey > 0);

  return {
    rootProps: {
      onDragOver: upload.handleDragOver,
      onDragLeave: upload.handleDragLeave,
      onDrop: upload.handleDropUpload,
    },
    shouldShowHeader,
    headerProps: {
      history,
      shareToken,
      isAdmin,
      isBulkMode,
      view,
      dragOverBreadcrumb: dragAndDrop.dragOverBreadcrumb,
      activeFileId,
      onBreadcrumbClick: handleBreadcrumbClick,
      onBreadcrumbDragOver: dragAndDrop.handleBreadcrumbDragOver,
      onBreadcrumbDragLeave: dragAndDrop.handleBreadcrumbDragLeave,
      onBreadcrumbDrop: (event: React.DragEvent, folder: { id: string }) =>
        dragAndDrop.onDropOnBreadcrumb(event, folder),
      onUploadClick: () => openUploadModal(),
      onShareFolderClick: () =>
        fileActions.handleShare({
          id: currentFolderId!,
          name: history[history.length - 1]?.name || t("folderDefaultName"),
          isFolder: true,
          mimeType: "application/vnd.google-apps.folder",
          modifiedTime: "",
          createdTime: "",
          hasThumbnail: false,
          webViewLink: "",
          trashed: false,
          source: currentFolderId?.startsWith("local-storage:")
            ? "local"
            : "google-drive",
        }),
      onRequestFileClick: () => setIsFileRequestModalOpen(true),
      onToggleBulkMode: () => setBulkMode(!isBulkMode),
      onSetView: setView,
      onDetailsClick: () => {
        const file = files.find((item) => item.id === activeFileId);
        if (file) {
          setDetailsFile(file);
        }
      },
      sort,
      onSortChange: setSort,
      onPrefetchFolder: handlePrefetchFolder,
    },
    contentProps: {
      isLoading,
      sessionStatus,
      shareToken,
      isLocked: isLockedImmediate,
      lockedFolderName: authTarget.folderName,
      lockedFolderId: authTarget.folderId,
      onAuthSubmit: handleAuthSubmit,
      onLocalAuthSubmit: handleLocalAuthSubmit,
      isAuthLoading,
      readmeFile,
      folderAccessToken,
      sortedFiles,
      activeFileId,
      error,
      isAdmin,
      uploads: upload.uploads,
      onItemClick: handleItemClick,
      onContextMenu: handleContextMenuWrapper,
      onEmptyAreaContextMenu: handleEmptyAreaContextMenu,
      onShareClick: handleQuickShare,
      onDetailsClick: (event: FileBrowserActionEvent, file: BrowserFile) => {
        event.stopPropagation();
        setDetailsFile(file);
      },
      onDownloadClick: (event: FileBrowserActionEvent, file: BrowserFile) =>
        handleQuickDownload(file, event),
      onDragStart: dragAndDrop.handleDragStart,
      onFileDrop: dragAndDrop.onDropOnFolder,
      onPrefetchItem: handlePrefetchItem,
      onFilePreview: (file: BrowserFile) => {
        if (isBulkMode) toggleSelection(file);
        else if (!file.isFolder) fileActions.setPreviewFile(file);
      },
      onFileDelete: (file: BrowserFile) => {
        fileActions.setContextMenu(null);
        fileActions.setActionState({ type: "delete", file });
      },
      onFileRename: (file: BrowserFile) => {
        fileActions.setContextMenu(null);
        fileActions.setActionState({ type: "rename", file });
      },
      onOpenSearch: () => {
        window.dispatchEvent(new CustomEvent("open-command-palette"));
      },
      isFetchingNextPage,
      nextPageToken,
      fetchNextPage,
      navigatingId,
      currentFolderId,
      onUploadClick: () => openUploadModal(),
    },
    modalsProps: {
      isFileRequestModalOpen,
      setIsFileRequestModalOpen,
      currentFolderId,
      folderName: history[history.length - 1]?.name || t("folderDefaultName"),
      imageEditorFile,
      setImageEditorFile,
      contextMenu: fileActions.contextMenu,
      setContextMenu: fileActions.setContextMenu,
      actionState: fileActions.actionState,
      setActionState: fileActions.setActionState,
      handleRename: fileActions.handleRename,
      handleDelete: fileActions.handleDelete,
      handleShare: fileActions.handleShare,
      handleMove: fileActions.handleMove,
      handleToggleFavorite: fileActions.handleToggleFavorite,
      handleCopy: fileActions.handleCopy,
      handleDownload: (file: DriveFile) => handleQuickDownload(file),
      handleArchivePreview: fileActions.handleArchivePreview,
      previewFile: fileActions.previewFile,
      setPreviewFile: fileActions.setPreviewFile,
      archivePreview: fileActions.archivePreview,
      setArchivePreview: fileActions.setArchivePreview,
      detailsFile,
      setDetailsFile,
      isUploadModalOpen: upload.isUploadModalOpen,
      setIsUploadModalOpen: upload.setIsUploadModalOpen,
      emptyContextMenu,
      uploadStart,
      onEmptyContextMenuAction: openUploadModal,
      onCloseEmptyContextMenu: () => setEmptyContextMenu(null),
      droppedFiles: upload.droppedFiles,
      handleFileSelect: upload.handleFileSelect,
      handleDragOver: upload.handleDragOver,
      handleDragLeave: upload.handleDragLeave,
      handleDropUpload: upload.handleDropUpload,
      isDragging: upload.isDragging,
      isAdmin,
      getSharePath: fileActions.getSharePath,
      favorites,
      showHistory,
      setShowHistory,
      handleTogglePin: fileActions.handleTogglePin,
      isFilePinned: fileActions.isFilePinned,
      shareToken,
    },
    galleryProps: {
      isOpen: gallery.isOpen,
      initialIndex: gallery.startIndex,
      images: gallery.imageFiles,
      onClose: gallery.closeGallery,
    },
  };
}
