import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ZeeFile } from "@/types/storage";
import {
  File as FileIcon,
  Video,
  Image,
  Music,
  Archive,
  LucideIcon,
  Folder,
  FileText,
  Sheet,
  Presentation,
} from "lucide-react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!+bytes) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function getIcon(mimeType: string): LucideIcon {
  if (typeof mimeType !== "string") return FileIcon;
  if (mimeType === "application/vnd.google-apps.folder") return Folder;
  if (mimeType.startsWith("image/")) return Image;
  if (mimeType.startsWith("video/")) return Video;
  if (mimeType.startsWith("audio/")) return Music;
  if (
    mimeType.startsWith("application/zip") ||
    mimeType.startsWith("application/x-rar-compressed") ||
    mimeType.startsWith("application/x-7z-compressed") ||
    mimeType.startsWith("application/x-tar")
  )
    return Archive;
  // Every Office type contains "officedocument", so "document" comes last.
  if (mimeType.includes("spreadsheet") || mimeType.includes("sheet"))
    return Sheet;
  if (mimeType.includes("presentation")) return Presentation;
  if (
    mimeType.startsWith("text/plain") ||
    mimeType.startsWith("text/markdown") ||
    mimeType.includes("document") ||
    mimeType.includes("wordprocessing")
  )
    return FileText;

  return FileIcon;
}

export const formatDuration = (seconds: number | string): string => {
  const numericSeconds = Number(seconds);
  if (isNaN(numericSeconds) || numericSeconds < 0) return "00:00";

  const hours = Math.floor(numericSeconds / 3600);
  const minutes = Math.floor((numericSeconds % 3600) / 60);
  const remainingSeconds = Math.floor(numericSeconds % 60);

  const formattedHours = String(hours).padStart(2, "0");
  const formattedMinutes = String(minutes).padStart(2, "0");
  const formattedSeconds = String(remainingSeconds).padStart(2, "0");

  if (hours > 0) {
    return `${formattedHours}:${formattedMinutes}:${formattedSeconds}`;
  }
  return `${formattedMinutes}:${formattedSeconds}`;
};

export function getFileType(file: { mimeType: string; name: string }): string {
  const mimeType = file.mimeType || "";
  const name = file.name.toLowerCase();

  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("image/")) return "image";
  if (
    mimeType === "application/pdf" ||
    mimeType === "application/vnd.google-apps.document" ||
    mimeType === "application/vnd.google-apps.spreadsheet" ||
    mimeType === "application/vnd.google-apps.presentation"
  )
    return "pdf";

  if (mimeType === "text/markdown" || name.endsWith(".md")) return "markdown";

  if (mimeType === "text/plain" || name.endsWith(".txt")) return "text";

  if (
    mimeType.startsWith("application/zip") ||
    name.endsWith(".zip") ||
    name.endsWith(".rar") ||
    name.endsWith(".7z")
  )
    return "archive";
  if (
    mimeType.includes("officedocument.wordprocessingml") ||
    name.endsWith(".docx")
  )
    return "office";
  if (
    mimeType.includes("officedocument.spreadsheetml") ||
    name.endsWith(".xlsx")
  )
    return "office";
  if (
    mimeType.includes("officedocument.presentationml") ||
    name.endsWith(".pptx")
  )
    return "office";
  if (mimeType === "application/epub+zip" || name.endsWith(".epub"))
    return "ebook";

  const codeExtensions = [
    "js",
    "ts",
    "jsx",
    "tsx",
    "json",
    "py",
    "css",
    "html",
    "sh",
    "java",
    "c",
    "cpp",
    "cs",
    "go",
    "rb",
    "php",
    "swift",
    "kt",
    "rs",
  ];
  const fileExtension = name.split(".").pop();
  if (fileExtension && codeExtensions.includes(fileExtension)) {
    return "code";
  }

  return "other";
}

export function getGoogleDriveLink(fileId: string): string {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export function getGoogleEditorLink(
  fileId: string,
  mimeType: string,
): string | null {
  if (
    mimeType.includes("spreadsheet") ||
    mimeType.includes("sheet") ||
    mimeType === "application/vnd.google-apps.spreadsheet"
  ) {
    return `https://docs.google.com/spreadsheets/d/${fileId}/edit`;
  }
  if (
    mimeType.includes("presentation") ||
    mimeType === "application/vnd.google-apps.presentation"
  ) {
    return `https://docs.google.com/presentation/d/${fileId}/edit`;
  }
  if (
    mimeType.includes("document") ||
    mimeType.includes("wordprocessingml") ||
    mimeType === "application/vnd.google-apps.document"
  ) {
    return `https://docs.google.com/document/d/${fileId}/edit`;
  }
  return null;
}

function appendQueryParam(url: string, key: string, value: string): string {
  const [headAndQuery, hash] = url.split("#", 2);
  const [head, query] = headAndQuery.split("?", 2);
  const params = new URLSearchParams(query ?? "");
  params.set(key, value);
  const queryString = params.toString();
  return `${head}${queryString ? `?${queryString}` : ""}${hash ? `#${hash}` : ""}`;
}

export function getPreviewUrl(downloadUrl: string, mimeType: string): string {
  const workspacePreviewMimes = new Set([
    "application/vnd.google-apps.document",
    "application/vnd.google-apps.spreadsheet",
    "application/vnd.google-apps.presentation",
    "application/vnd.google-apps.drawing",
  ]);

  if (mimeType === "application/pdf") {
    return appendQueryParam(downloadUrl, "preview", "1");
  }

  if (workspacePreviewMimes.has(mimeType)) {
    return appendQueryParam(
      appendQueryParam(downloadUrl, "export", "pdf"),
      "preview",
      "1",
    );
  }

  return downloadUrl;
}

export function getLanguageFromFilename(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const langMap: Record<string, string> = {
    js: "javascript",
    ts: "typescript",
    jsx: "jsx",
    tsx: "tsx",
    json: "json",
    py: "python",
    css: "css",
    html: "html",
    md: "markdown",
    txt: "text",
    sh: "bash",
    java: "java",
    c: "c",
    cpp: "cpp",
    cs: "csharp",
    go: "go",
    rb: "ruby",
    php: "php",
    swift: "swift",
    kt: "kotlin",
    rs: "rust",
  };
  return langMap[ext] || "clike";
}

const NOT_CODE = new Set(["clike", "markdown", "text"]);

/** `PY` for `main.py`; null when the file is not source code. */
export function getCodeLabel(name: string): string | null {
  if (!name.includes(".") || NOT_CODE.has(getLanguageFromFilename(name))) {
    return null;
  }
  return name.slice(name.lastIndexOf(".") + 1).toUpperCase();
}

export function hexToHsl(hex: string): string {
  let c = hex.substring(1).split("");
  if (c.length === 3) {
    c = [c[0], c[0], c[1], c[1], c[2], c[2]];
  }
  const r = parseInt(c.slice(0, 2).join(""), 16) / 255;
  const g = parseInt(c.slice(2, 4).join(""), 16) / 255;
  const b = parseInt(c.slice(4, 6).join(""), 16) / 255;

  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  let h = 0,
    s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return `${(h * 360).toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

export const MASONRY_BREAKPOINTS = {
  default: 5,
  1536: 5,
  1280: 4,
  1024: 3,
  768: 2,
  640: 1,
};

export function getPrivateFolderIds(): string[] {
  const ids = process.env.PRIVATE_FOLDER_IDS;
  if (!ids) return [];
  if (ids.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(ids);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return ids
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}
export function cleanMediaTitle(filename: string): {
  title: string;
  year?: string;
} {
  const name = filename.replace(/\.[^/.]+$/, "");

  const yearMatch = name.match(
    /(?:\.|\(|\[| |^)(19\d{2}|20\d{2})(?:\.|\)|\]| |$)/,
  );
  const year = yearMatch ? yearMatch[1] : undefined;

  const noise = [
    // Separators first: `_` counts as a letter for the word boundaries below.
    /[._]/g,
    /\b\d{3,4}p\b/gi,
    /\bhdr(\d+)?\b/gi,
    /\b(bluray|web[- ]?dl|webrip|brrip|dvdrip)\b/gi,
    /\b(x264|x265|h264|h265|hevc)\b/gi,
    /\b(dts|aac|ac3|truehd|atmos)\d*\b/gi,
    /\bdual[- ]?audio\b/gi,
    /\bmulti\b/gi,
    /\bsub(bed|s)?\b/gi,
    /\[.*?\]/g,
    /\(.*?\)/g,
    /\{.*?\}/g,
    /-/g,
  ];

  let cleaned = name;

  if (year) {
    const yearIndex = cleaned.indexOf(year);
    if (yearIndex > 0) {
      cleaned = cleaned.substring(0, yearIndex);
    }
  }

  noise.forEach((pattern) => {
    cleaned = cleaned.replace(pattern, " ");
  });

  cleaned = cleaned.replace(/\s+/g, " ").trim();

  return {
    title: cleaned || filename,
    year,
  };
}

export function getBaseUrl(): string {
  if (typeof window !== "undefined") {
    return window.location.origin;
  }

  if (process.env.NEXTAUTH_URL) {
    return process.env.NEXTAUTH_URL.replace(/\/$/, "");
  }

  return "http://localhost:3000";
}

export function extractExcerpt(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  const truncated = cleaned.slice(0, maxLen);
  const lastSpace = truncated.lastIndexOf(" ");
  return lastSpace > 0 ? truncated.slice(0, lastSpace) + "…" : truncated + "…";
}

export function buildDownloadUrl(
  fileId: string,
  tokens: { shareToken?: string | null; accessToken?: string | null } = {},
): string {
  const params = new URLSearchParams({ fileId });
  if (tokens.shareToken) params.set("share_token", tokens.shareToken);
  if (tokens.accessToken) params.set("access_token", tokens.accessToken);
  return `/api/download?${params.toString()}`;
}

/**
 * The image to show for a file; songs use the cover inside the file. Source
 * code has none, because its icon names the language.
 */
export function getThumbnailSrc(
  file: Pick<
    ZeeFile,
    "id" | "name" | "mimeType" | "modifiedTime" | "thumbnailLink"
  > & {
    uploadStatus?: string;
  },
  size: number,
  shareToken?: string | null,
): string | undefined {
  if (getCodeLabel(file.name)) return undefined;
  if (file.thumbnailLink) {
    return file.thumbnailLink.replace(/=s\d+/, `=s${size}`);
  }
  if (file.uploadStatus || !file.mimeType?.startsWith("audio/")) {
    return undefined;
  }
  const params = new URLSearchParams({ fileId: file.id });
  // Only makes the browser ask again after the file changed.
  if (file.modifiedTime) params.set("v", file.modifiedTime);
  if (shareToken) params.set("share_token", shareToken);
  return `/api/audio-cover?${params.toString()}`;
}

export function triggerDownload(url: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = url;
  document.body.appendChild(iframe);
  setTimeout(() => {
    document.body.removeChild(iframe);
  }, 5000);
}

/** False where the clipboard is unavailable, such as on plain HTTP. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
