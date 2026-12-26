"use client";
import { useScrollLock } from "@/hooks/useScrollLock";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { UploadCloud, Loader2 } from "lucide-react";
import type { DriveFile } from "@/lib/drive";
import { requiresDriveAuth } from "@/lib/file-location";
import type { UploadStart } from "@/components/modals/UploadModal";
import type { ActionState, ContextMenuState } from "@/hooks/useFileActions";
import { useTranslations } from "next-intl";

const ModalLoading = () => {
  const t = useTranslations("Common");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-4 p-8 bg-background rounded-lg">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="text-sm text-muted-foreground">{t("loading")}</span>
      </div>
    </div>
  );
};

const FileRequestModal = dynamic(
  () => import("@/components/modals/FileRequestModal"),
  { loading: () => <ModalLoading />, ssr: false },
);

const ImageEditorModal = dynamic(
  () => import("@/components/modals/ImageEditorModal"),
  { loading: () => <ModalLoading />, ssr: false },
);

const ArchivePreviewModal = dynamic(
  () => import("@/components/modals/ArchivePreviewModal"),
  { loading: () => <ModalLoading />, ssr: false },
);

const FileRevisionsModal = dynamic(
  () => import("@/components/modals/FileRevisionsModal"),
  { loading: () => <ModalLoading />, ssr: false },
);

const MoveModal = dynamic(() => import("@/components/modals/MoveModal"), {
  loading: () => <ModalLoading />,
  ssr: false,
});

const UploadModal = dynamic(() => import("@/components/modals/UploadModal"), {
  loading: () => <ModalLoading />,
  ssr: false,
});

const FileDetail = dynamic(
  () => import("@/components/file-browser/FileDetail"),
  { loading: () => <ModalLoading />, ssr: false },
);

import ContextMenu from "@/components/file-browser/ContextMenu";
import EmptyAreaContextMenu from "@/components/file-browser/EmptyAreaContextMenu";
import RenameModal from "@/components/modals/RenameModal";
import DeleteConfirm from "@/components/modals/DeleteConfirm";
import ShareButton from "@/components/file-browser/ShareButton";
import { ARCHIVE_PREVIEW_MAX_BYTES } from "@/lib/constants";

// Outside the component, so it runs once per dialog and not on each render.
const focusOnMount = (element: HTMLElement | null) => element?.focus();

interface FileBrowserModalsProps {
  isFileRequestModalOpen: boolean;
  setIsFileRequestModalOpen: (open: boolean) => void;
  currentFolderId: string;
  folderName: string;
  imageEditorFile: DriveFile | null;
  setImageEditorFile: (file: DriveFile | null) => void;
  contextMenu: ContextMenuState;
  setContextMenu: (state: ContextMenuState) => void;
  actionState: ActionState;
  setActionState: (state: ActionState) => void;
  handleRename: (newName: string) => Promise<void>;
  handleDelete: () => Promise<void>;
  handleShare: (file: DriveFile | null) => void;
  handleMove: (newParentId: string) => Promise<void>;
  handleToggleFavorite: () => void;
  handleCopy: () => void;
  handleDownload: (file: DriveFile) => void;
  handleArchivePreview: () => void;
  previewFile: DriveFile | null;
  setPreviewFile: (file: DriveFile | null) => void;
  archivePreview: DriveFile | null;
  setArchivePreview: (file: DriveFile | null) => void;
  detailsFile: DriveFile | null;
  setDetailsFile: (file: DriveFile | null) => void;
  isUploadModalOpen: boolean;
  setIsUploadModalOpen: (open: boolean) => void;
  emptyContextMenu: { x: number; y: number } | null;
  uploadStart?: UploadStart;
  onEmptyContextMenuAction: (start: UploadStart) => void;
  onCloseEmptyContextMenu: () => void;
  droppedFiles: FileList | null;
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: (e: React.DragEvent) => void;
  handleDropUpload: (e: React.DragEvent) => Promise<void>;
  isDragging: boolean;
  isAdmin: boolean;
  getSharePath: (file: DriveFile) => string;
  favorites: string[];
  showHistory: boolean;
  setShowHistory: (show: boolean) => void;
  handleTogglePin: () => void;
  isFilePinned: (id: string) => boolean;
  shareToken: string | null;
}

export default function FileBrowserModals(props: FileBrowserModalsProps) {
  const {
    isFileRequestModalOpen,
    setIsFileRequestModalOpen,
    currentFolderId,
    folderName,
    imageEditorFile,
    setImageEditorFile,
    contextMenu,
    setContextMenu,
    actionState = { type: null, file: null },
    setActionState,
    handleRename,
    handleDelete,
    handleShare,
    handleMove,
    handleToggleFavorite,
    handleCopy,
    handleDownload,
    handleArchivePreview,
    previewFile,
    setPreviewFile,
    archivePreview,
    setArchivePreview,
    setDetailsFile,
    isUploadModalOpen,
    setIsUploadModalOpen,
    emptyContextMenu,
    uploadStart,
    onEmptyContextMenuAction,
    onCloseEmptyContextMenu,
    droppedFiles,
    handleFileSelect,
    handleDragOver,
    handleDragLeave,
    handleDropUpload,
    isDragging,
    isAdmin,
    getSharePath,
    favorites,
    showHistory,
    handleTogglePin,
    isFilePinned,
    shareToken,
  } = props;

  const ARCHIVE_PREVIEW_LIMIT_BYTES = ARCHIVE_PREVIEW_MAX_BYTES;
  const t = useTranslations("FileBrowserModals");

  useScrollLock(
    Boolean(
      isFileRequestModalOpen ||
      imageEditorFile ||
      previewFile ||
      archivePreview ||
      showHistory ||
      isUploadModalOpen ||
      actionState.type !== null,
    ),
  );

  return (
    <AnimatePresence>
      {isFileRequestModalOpen && (
        <Suspense fallback={<ModalLoading />}>
          <FileRequestModal
            folderId={currentFolderId}
            folderName={folderName}
            onClose={() => setIsFileRequestModalOpen(false)}
          />
        </Suspense>
      )}

      {imageEditorFile && (
        <Suspense fallback={<ModalLoading />}>
          <ImageEditorModal
            file={imageEditorFile}
            onClose={() => setImageEditorFile(null)}
          />
        </Suspense>
      )}

      {emptyContextMenu && (
        <EmptyAreaContextMenu
          x={emptyContextMenu.x}
          y={emptyContextMenu.y}
          onClose={onCloseEmptyContextMenu}
          onNewFolder={() => onEmptyContextMenuAction("newFolder")}
          onUploadFiles={() => onEmptyContextMenuAction("files")}
          onUploadFolder={() => onEmptyContextMenuAction("folder")}
        />
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          isImage={contextMenu.file.mimeType.startsWith("image/")}
          onEditImage={() => {
            setImageEditorFile(contextMenu.file);
            setContextMenu(null);
          }}
          onRename={() => {
            setActionState({ type: "rename", file: contextMenu.file });
            setContextMenu(null);
          }}
          onDelete={() => {
            setActionState({ type: "delete", file: contextMenu.file });
            setContextMenu(null);
          }}
          onShare={() => {
            handleShare(contextMenu.file);
            setContextMenu(null);
          }}
          onMove={() => {
            setActionState({ type: "move", file: contextMenu.file });
            setContextMenu(null);
          }}
          isFavorite={favorites.includes(contextMenu.file.id)}
          onToggleFavorite={handleToggleFavorite}
          onCopy={handleCopy}
          onDownload={() => {
            handleDownload(contextMenu.file);
            setContextMenu(null);
          }}
          onShowDetails={() => {
            setDetailsFile(contextMenu.file);
            setContextMenu(null);
          }}
          onPreview={() => {
            if (!contextMenu.file.isFolder) setPreviewFile(contextMenu.file);
            setContextMenu(null);
          }}
          onShowHistory={() => {
            setActionState({ type: "history", file: contextMenu.file });
            setContextMenu(null);
          }}
          isArchive={
            contextMenu.file.mimeType === "application/zip" ||
            contextMenu.file.mimeType.includes("compressed") ||
            contextMenu.file.mimeType.includes("tar")
          }
          isArchivePreviewable={
            (contextMenu.file.mimeType === "application/zip" ||
              contextMenu.file.mimeType.includes("compressed")) &&
            parseInt(contextMenu.file.size || "0", 10) <=
              ARCHIVE_PREVIEW_LIMIT_BYTES
          }
          onArchivePreview={handleArchivePreview}
          isFolder={contextMenu.file.isFolder}
          isPinned={isFilePinned(contextMenu.file.id)}
          onTogglePin={handleTogglePin}
          isAdmin={isAdmin}
          onOpenNewTab={() => {
            const sharePath = getSharePath(contextMenu.file);
            let finalUrl = sharePath;
            if (shareToken) {
              finalUrl += `?share_token=${shareToken}`;
            }
            window.open(finalUrl, "_blank");
            setContextMenu(null);
          }}
        />
      )}

      {actionState.type === "rename" && actionState.file && (
        <RenameModal
          currentName={actionState.file.name}
          onClose={() => setActionState({ type: null, file: null })}
          onRename={handleRename}
        />
      )}

      {actionState.type === "delete" && actionState.file && (
        <DeleteConfirm
          itemName={actionState.file.name}
          permanent={!requiresDriveAuth(actionState.file.id)}
          onClose={() => setActionState({ type: null, file: null })}
          onConfirm={handleDelete}
        />
      )}

      {actionState.type === "share" && actionState.file && (
        <ShareButton
          path={getSharePath(actionState.file)}
          itemName={actionState.file.name}
          isOpen={true}
          onClose={() => setActionState({ type: null, file: null })}
        />
      )}

      {actionState.type === "move" && actionState.file && (
        <Suspense fallback={<ModalLoading />}>
          <MoveModal
            fileToMove={actionState.file}
            onClose={() => setActionState({ type: null, file: null })}
            onConfirmMove={handleMove}
            initialFolderId={currentFolderId}
          />
        </Suspense>
      )}

      {isUploadModalOpen && (
        <Suspense fallback={<ModalLoading />}>
          <UploadModal
            start={uploadStart}
            isOpen={isUploadModalOpen}
            onClose={() => setIsUploadModalOpen(false)}
            initialFiles={droppedFiles}
            handleFileSelect={handleFileSelect}
            handleDragOver={handleDragOver}
            handleDragLeave={handleDragLeave}
            handleDropUpload={handleDropUpload}
            isDragging={isDragging}
          />
        </Suspense>
      )}

      {previewFile && (
        <motion.div
          ref={focusOnMount}
          role="dialog"
          aria-modal="true"
          aria-label={previewFile.name}
          tabIndex={-1}
          className="fixed inset-0 z-[100] bg-black flex flex-col outline-none"
          onClick={() => setPreviewFile(null)}
          onKeyDown={(e) => {
            if (e.defaultPrevented || e.repeat) return;
            // Space on a button or player inside belongs to that control.
            const isSpace = e.key === " " && e.target === e.currentTarget;
            if (!isSpace && e.key !== "Escape") return;
            e.preventDefault();
            setPreviewFile(null);
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="relative w-full h-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <Suspense fallback={<ModalLoading />}>
              <FileDetail
                file={previewFile}
                isModal={true}
                currentFolderId={currentFolderId}
                onCloseModal={() => setPreviewFile(null)}
              />
            </Suspense>
          </div>
        </motion.div>
      )}

      {archivePreview && (
        <Suspense fallback={<ModalLoading />}>
          <ArchivePreviewModal
            file={archivePreview}
            onClose={() => setArchivePreview(null)}
          />
        </Suspense>
      )}

      {actionState.type === "history" && actionState.file && (
        <Suspense fallback={<ModalLoading />}>
          <FileRevisionsModal
            fileId={actionState.file.id}
            fileName={actionState.file.name}
            onClose={() => setActionState({ type: null, file: null })}
          />
        </Suspense>
      )}

      {isDragging && isAdmin && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-primary/30 backdrop-blur-sm"
        >
          <div className="flex flex-col items-center justify-center p-12 bg-background rounded-lg shadow-2xl ring-4 ring-primary ring-dashed">
            <UploadCloud className="h-24 w-24 text-primary" />
            <p className="mt-4 text-2xl font-semibold text-foreground">
              {t("dropToUpload")}
            </p>
            <p className="text-muted-foreground">{t("toThisFolder")}</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
