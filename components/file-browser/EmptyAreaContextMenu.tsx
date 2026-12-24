"use client";

import { FolderPlus, UploadCloud, FolderUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { ContextMenuItem, ContextMenuPanel } from "./ContextMenuPanel";

interface EmptyAreaContextMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  onNewFolder: () => void;
  onUploadFiles: () => void;
  onUploadFolder: () => void;
}

export default function EmptyAreaContextMenu({
  x,
  y,
  onClose,
  onNewFolder,
  onUploadFiles,
  onUploadFolder,
}: EmptyAreaContextMenuProps) {
  const t = useTranslations("EmptyContextMenu");

  return (
    <ContextMenuPanel x={x} y={y} onClose={onClose} cancelLabel={t("cancel")}>
      <ContextMenuItem
        onClick={onNewFolder}
        icon={FolderPlus}
        label={t("newFolder")}
      />
      <ContextMenuItem
        onClick={onUploadFiles}
        icon={UploadCloud}
        label={t("uploadFiles")}
      />
      <ContextMenuItem
        onClick={onUploadFolder}
        icon={FolderUp}
        label={t("uploadFolder")}
      />
    </ContextMenuPanel>
  );
}
