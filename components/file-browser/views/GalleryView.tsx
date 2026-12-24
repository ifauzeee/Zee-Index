import React, { useEffect, useLayoutEffect, useState } from "react";
import { motion } from "framer-motion";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { FolderSearch, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { MASONRY_BREAKPOINTS } from "@/lib/utils";
import FileItem from "../FileItem";
import EmptyState from "../EmptyState";
import { FileBrowserViewProps } from "./types";

function getColumnCount() {
  const width = window.innerWidth;
  const breakpoint = Object.entries(MASONRY_BREAKPOINTS).find(
    ([max]) => width <= Number(max),
  );
  return breakpoint ? breakpoint[1] : MASONRY_BREAKPOINTS.default;
}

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
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(2);
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    const update = () => {
      setColumns(getColumnCount());
      if (list) setOffset(list.getBoundingClientRect().top + window.scrollY);
    };
    update();
    const observer = new ResizeObserver(update);
    if (list?.parentElement) observer.observe(list.parentElement);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [list]);

  // Only items near the screen are created; each goes to the shortest column.
  const virtualizer = useWindowVirtualizer({
    count: files.length,
    lanes: columns,
    estimateSize: () => 260,
    getItemKey: (index) => files[index].id,
    overscan: columns * 2,
    scrollMargin: offset,
  });

  // A focused item far off screen does not exist yet, so scroll to its place.
  useEffect(() => {
    if (focusedIndex >= 0) virtualizer.scrollToIndex(focusedIndex);
  }, [focusedIndex, virtualizer]);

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
      <div
        ref={setList}
        className="relative -mx-2"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const index = item.index;
          const file = files[index];
          const isShared =
            !file.uploadStatus &&
            shareLinks.some(
              (link) => !link.isCollection && link.path.includes(file.id),
            );
          const isFocused = index === focusedIndex;

          return (
            <div
              key={item.key}
              data-index={index}
              ref={virtualizer.measureElement}
              className="absolute top-0 px-2 pb-3"
              style={{
                left: `${(item.lane * 100) / columns}%`,
                width: `${100 / columns}%`,
                transform: `translateY(${item.start - offset}px)`,
              }}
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
      </div>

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
