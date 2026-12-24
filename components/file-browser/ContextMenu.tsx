"use client";

import { useUser } from "@/hooks/useUser";
import {
  Pencil,
  Trash2,
  Share2,
  Move,
  Star,
  Copy,
  Info,
  Eye,
  Archive,
  Edit3,
  Pin,
  PinOff,
  ExternalLink,
  Download,
  History,
} from "lucide-react";
import { formatBytes } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { ContextMenuItem, ContextMenuPanel } from "./ContextMenuPanel";
import { ARCHIVE_PREVIEW_MAX_BYTES } from "@/lib/constants";

interface ContextMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
  onShare: () => void;
  onMove: () => void;
  onToggleFavorite: () => void;
  isFavorite: boolean;
  onCopy: () => void;
  onDownload: () => void;
  onShowDetails: () => void;
  onPreview: () => void;
  isArchive: boolean;
  onArchivePreview: () => void;
  isArchivePreviewable: boolean;
  isImage: boolean;
  onEditImage: () => void;
  isFolder: boolean;
  isPinned: boolean;
  onTogglePin: () => void;
  isAdmin: boolean;
  onOpenNewTab: () => void;
  onShowHistory?: () => void;
}

export default function ContextMenu({
  x,
  y,
  onClose,
  onRename,
  onDelete,
  onShare,
  onMove,
  onToggleFavorite,
  isFavorite,
  onCopy,
  onDownload,
  onShowDetails,
  onPreview,
  isArchive,
  onArchivePreview,
  isArchivePreviewable,
  isImage,
  onEditImage,
  isFolder,
  isPinned,
  onTogglePin,
  isAdmin,
  onOpenNewTab,
  onShowHistory,
}: ContextMenuProps) {
  const t = useTranslations("ContextMenu");
  const user = useUser();

  return (
    <ContextMenuPanel x={x} y={y} onClose={onClose} cancelLabel={t("cancel")}>
      {!isFolder && (
        <>
          <ContextMenuItem
            onClick={onPreview}
            icon={Eye}
            label={t("preview")}
          />
          <ContextMenuItem
            onClick={onOpenNewTab}
            icon={ExternalLink}
            label={t("openInNewTab")}
          />
          <ContextMenuItem
            onClick={onDownload}
            icon={Download}
            label={t("download")}
          />
        </>
      )}

      {isImage && isAdmin && (
        <ContextMenuItem
          onClick={onEditImage}
          icon={Edit3}
          label={t("editImage")}
        />
      )}

      <ContextMenuItem
        onClick={onShowDetails}
        icon={Info}
        label={t("viewDetails")}
      />

      {!isFolder && isAdmin && (
        <ContextMenuItem
          onClick={onShowHistory}
          icon={History}
          label={t("versionHistory")}
        />
      )}

      {isArchive && (
        <ContextMenuItem
          onClick={isArchivePreviewable ? onArchivePreview : undefined}
          disabled={!isArchivePreviewable}
          icon={Archive}
          label={
            !isArchivePreviewable
              ? t("archiveTooBig", {
                  size: formatBytes(ARCHIVE_PREVIEW_MAX_BYTES),
                })
              : t("viewArchive")
          }
        />
      )}

      {isFolder && isAdmin && (
        <>
          <li role="separator" className="border-t my-2 border-border/50"></li>
          <ContextMenuItem
            onClick={onTogglePin}
            icon={isPinned ? PinOff : Pin}
            label={isPinned ? t("unpin") : t("pinFolder")}
          />
        </>
      )}

      <li role="separator" className="border-t my-2 border-border/50"></li>

      {user && !user.isGuest && (
        <ContextMenuItem
          onClick={onToggleFavorite}
          icon={Star}
          variant={isFavorite ? "warning" : "default"}
          label={isFavorite ? t("removeFavorite") : t("addFavorite")}
        />
      )}

      {isAdmin && (
        <>
          <ContextMenuItem onClick={onShare} icon={Share2} label={t("share")} />
          <ContextMenuItem onClick={onCopy} icon={Copy} label={t("makeCopy")} />
          <ContextMenuItem onClick={onMove} icon={Move} label={t("move")} />
          <ContextMenuItem
            onClick={onRename}
            icon={Pencil}
            label={t("rename")}
          />

          <li role="separator" className="border-t my-2 border-border/50"></li>

          <ContextMenuItem
            onClick={onDelete}
            icon={Trash2}
            label={t("delete")}
            variant="danger"
          />
        </>
      )}
    </ContextMenuPanel>
  );
}
