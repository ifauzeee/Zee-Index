import type { DriveFile } from "@/lib/drive";
import type { DriveErrorCode } from "@/lib/errors";
import type {
  FileRequestLink as PersistedFileRequestLink,
  ShareTokenPayload as ParsedShareTokenPayload,
} from "@/lib/link-payloads";

export interface Toast {
  id: string;
  message: string;
  type: "success" | "error" | "info";
  duration?: number;
}

export interface NotificationItem {
  id: string;
  message: string;
  type: "success" | "error" | "info";
  timestamp: number;
  read: boolean;
}

export interface ShareLink {
  id: string;
  path: string;
  token: string;
  jti: string;
  expiresAt: string;
  loginRequired: boolean;
  itemName: string;
  viewCount?: number;
  isCollection?: boolean;
  maxUses?: number | null;
  preventDownload?: boolean;
  directDownload?: boolean;
  hasWatermark?: boolean;
  watermarkText?: string | null;
}

interface SharePolicy {
  preventDownload?: boolean;
  directDownload?: boolean;
  hasWatermark?: boolean;
  watermarkText?: string | null;
}

export type ShareTokenPayload = ParsedShareTokenPayload;

export type FileRequestLink = PersistedFileRequestLink;

export interface UserProfile {
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role?: "USER" | "ADMIN" | "GUEST" | "EDITOR";
  isGuest?: boolean;
}

export type ViewMode = "list" | "grid" | "gallery";
export type SortKey = "name" | "size" | "modifiedTime";
export type SortOrder = "asc" | "desc";
export type DensityMode = "comfortable" | "compact";

interface SortState {
  key: SortKey;
  order: SortOrder;
}

export interface UploadItem {
  id: string;
  name: string;
  parentId: string;
  progress: number;
  status: "uploading" | "success" | "error";
  error?: string;
  cancel: () => void;
}

export interface UISlice {
  view: ViewMode;
  setView: (view: ViewMode) => void;
  density: DensityMode;
  setDensity: (density: DensityMode) => void;
  sort: SortState;
  setSort: (key: SortKey) => void;
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  setSidebarOpen: (isOpen: boolean) => void;
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id">) => void;
  removeToast: (id: string) => void;
  notifications: NotificationItem[];
  addNotification: (notification: NotificationItem) => void;
  isNotificationOpen: boolean;
  toggleNotificationCenter: () => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
  isTheaterMode: boolean;
  toggleTheaterMode: () => void;
}

export interface AuthSlice {
  isLocalStorageUnlocked: boolean;
  unlockLocalStorage: (password: string) => Promise<boolean>;
  lockLocalStorage: () => Promise<boolean>;
  checkLocalStorageAuth: () => void;
  isGoogleAuthHealthy: boolean;
  googleAuthError: string | null;
  googleAuthErrorCode: DriveErrorCode | null;
  setGoogleAuthHealth: (
    isHealthy: boolean,
    error?: string | null,
    code?: DriveErrorCode | null,
  ) => void;
}

export interface FileSlice {
  refreshKey: number;
  triggerRefresh: () => void;
  isBulkMode: boolean;
  selectedFiles: DriveFile[];
  toggleSelection: (file: DriveFile) => void;
  setSelectedFiles: (files: DriveFile[]) => void;
  setBulkMode: (isActive: boolean) => void;
  clearSelection: () => void;
  shareToken: string | null;
  sharePolicy: SharePolicy | null;
  setShareToken: (token: string | null) => void;
  folderTokens: Record<string, string>;
  setFolderToken: (folderId: string, token: string) => void;
  currentFolderId: string | null;
  setCurrentFolderId: (id: string | null) => void;
  navigatingId: string | null;
  setNavigatingId: (id: string | null) => void;
  currentFileId: string | null;
  setCurrentFileId: (id: string | null) => void;
  detailsFile: DriveFile | null;
  setDetailsFile: (file: DriveFile | null) => void;
  videoProgress: Record<string, number>;
  setVideoProgress: (fileId: string, time: number) => void;
  uploads: Record<string, UploadItem>;
  setUpload: (upload: UploadItem) => void;
  removeUpload: (id: string) => void;
}

export interface AudioSlice {
  activeAudioFile: DriveFile | null;
  audioQueue: DriveFile[];
  isAudioPlaying: boolean;
  playAudio: (file: DriveFile, queue?: DriveFile[]) => void;
  toggleAudioPlay: () => void;
  closeAudio: () => void;
  playNextTrack: () => void;
  playPrevTrack: () => void;
  addToQueue: (files: DriveFile[]) => void;
  removeFromQueue: (fileId: string) => void;
}

export type AppState = UISlice & AuthSlice & FileSlice & AudioSlice;
