import React from "react";
import type { DriveFile } from "@/lib/drive";
import { cn, getCodeLabel, getIcon } from "@/lib/utils";

/** Background per extension; the text is white unless the color is light. */
const LABEL_COLORS: Record<string, string> = {
  PY: "#3572a5",
  GO: "#007a99",
  JS: "#f7df1e",
  JSX: "#61dafb",
  TS: "#3178c6",
  TSX: "#235a97",
  JSON: "#57606a",
  HTML: "#c9401c",
  CSS: "#663399",
  SH: "#2f6f3e",
  JAVA: "#a65e12",
  C: "#555555",
  CPP: "#b8336a",
  CS: "#178600",
  RB: "#a3161f",
  PHP: "#4f5b93",
  SWIFT: "#c2381f",
  KT: "#7f52ff",
  RS: "#8a4b2a",
};
const LIGHT_LABELS = new Set(["JS", "JSX"]);

interface FileTypeIconProps {
  file: Pick<DriveFile, "name" | "mimeType" | "isFolder">;
  size?: number;
  className?: string;
}

/** The icon of a file: its language for source code, else its general type. */
export default function FileTypeIcon({
  file,
  size = 24,
  className,
}: FileTypeIconProps) {
  const label = file.isFolder ? null : getCodeLabel(file.name);
  if (!label) {
    return React.createElement(getIcon(file.mimeType), { size, className });
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      // The file name next to it already has the extension.
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="5"
        fill={LABEL_COLORS[label]}
      />
      <text
        x="12"
        y="12"
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="ui-monospace, monospace"
        fontWeight="700"
        fontSize={label.length > 4 ? 5.5 : label.length > 2 ? 7 : 10}
        fill={LIGHT_LABELS.has(label) ? "#1f2328" : "#ffffff"}
      >
        {label}
      </text>
    </svg>
  );
}
