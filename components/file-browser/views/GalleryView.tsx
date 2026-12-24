import React from "react";
import { motion } from "framer-motion";
import Masonry from "react-masonry-css";
import { FolderSearch, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { MASONRY_BREAKPOINTS } from "@/lib/utils";
import FileItem from "../FileItem";
import EmptyState from "../EmptyState";
import { FileBrowserViewProps } from "./types";

export default function GalleryView({
  files,
  onItemClick,
  onItemContextMenu,
  activeFileId,
  focusedIndex = -1,
  onShareClick,
  onDetailsClick,
  onDownloadClick,
  isAdmin,
  onDragStart,
  onFileDrop,
  onPrefetchItem,
  onToggleFavorite,
  selectedFiles,
  isBulkMode,
  shareLinks,
  density,
  isFetchingNextPage,
  nextPageToken,
  navigatingId,
  onUploadClick,
}: FileBrowserViewProps) {
  const t = useTranslations("FileList");
  const tBrowser = useTranslations("FileBrowser");

  if (files.length === 0 && !isFetchingNextPage) {
    return (
      <div className="text-center py-20 text-muted-foreground col-span-full">
        <EmptyState
          icon={FolderSearch}
          title={t("emptyTitle")}
          message={t("emptyMessage")}
          action={
            onUploadClick
              ? { label: tBrowser("upload"), onClick: onUploadClick }
              : null
          }
        />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <Masonry
        breakpointCols={MASONRY_BREAKPOINTS}
        className="flex w-auto -ml-4"
        columnClassName="pl-4 bg-clip-padding"
      >
        {files.map((file, index) => {
          const isShared =
            !file.uploadStatus &&
            shareLinks.some(
              (link) => !link.isCollection && link.path.includes(file.id),
            );
          const isFocused = index === focusedIndex;

          return (
            // The browser skips drawing what is far off screen. The padding
            // keeps the focus ring inside what it clips to.
            <div
              key={file.id}
              className="-mx-1 -mt-1 mb-3 px-1 pt-1 [content-visibility:auto] [contain-intrinsic-size:auto_200px]"
            >
              <div
                data-file-index={index}
                className={
                  isFocused
                    ? "ring-2 ring-primary ring-offset-2 ring-offset-background rounded-lg pb-2"
                    : "pb-2"
                }
              >
                <FileItem
                  file={file}
                  onClick={(e) => onItemClick(file, e)}
                  onContextMenu={onItemContextMenu}
                  isSelected={selectedFiles.some((f) => f.id === file.id)}
                  isActive={!isBulkMode && activeFileId === file.id}
                  isBulkMode={isBulkMode}
                  onShare={onShareClick}
                  onShowDetails={onDetailsClick}
                  onDownload={onDownloadClick}
                  onToggleFavorite={
                    onToggleFavorite && ((e) => onToggleFavorite(e, file))
                  }
                  isAdmin={isAdmin}
                  onDragStart={onDragStart}
                  onFileDrop={onFileDrop}
                  onMouseEnter={() => {
                    if (onPrefetchItem && !file.uploadStatus) {
                      onPrefetchItem(file);
                    }
                  }}
                  density={density}
                  isShared={isShared}
                  uploadProgress={file.uploadProgress}
                  uploadStatus={file.uploadStatus}
                  uploadError={file.uploadError}
                  isNavigating={navigatingId === file.id}
                />
              </div>
            </div>
          );
        })}
      </Masonry>

      <div className="flex justify-center items-center p-8 mb-16">
        {isFetchingNextPage ? (
          <Loader2 className="animate-spin text-primary" />
        ) : !nextPageToken && files.length > 0 ? (
          <span className="text-sm text-muted-foreground">
            {t("endOfList")}
          </span>
        ) : null}
      </div>
    </motion.div>
  );
}
