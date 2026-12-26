export const GOOGLE_DRIVE_API_BASE_URL = "https://www.googleapis.com/drive/v3";
export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

export const MIME_TYPES = {
  FOLDER: "application/vnd.google-apps.folder",
  SHORTCUT: "application/vnd.google-apps.shortcut",
  GOOGLE_DOC: "application/vnd.google-apps.document",
  GOOGLE_SHEET: "application/vnd.google-apps.spreadsheet",
  GOOGLE_SLIDES: "application/vnd.google-apps.presentation",
  GOOGLE_DRAWING: "application/vnd.google-apps.drawing",
  GOOGLE_SCRIPT: "application/vnd.google-apps.script",
} as const;

export const EXPORT_TYPE_MAP = {
  [MIME_TYPES.GOOGLE_DOC]: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ".docx",
  },
  [MIME_TYPES.GOOGLE_SHEET]: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: ".xlsx",
  },
  [MIME_TYPES.GOOGLE_SLIDES]: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ext: ".pptx",
  },
  [MIME_TYPES.GOOGLE_DRAWING]: {
    mime: "image/png",
    ext: ".png",
  },
  [MIME_TYPES.GOOGLE_SCRIPT]: {
    mime: "application/vnd.google-apps.script+json",
    ext: ".json",
  },
} as const;

export const REDIS_KEYS = {
  ACCESS_TOKEN: "google:access-token",
  SHARE_ITEMS: "zee-index:share-items:",
  FILE_REQUESTS: "zee-index:file-requests",
  ACCESS_REQUESTS: "zee-index:access-requests:v3",
  MANUAL_DRIVES: "zee-index:manual-drives",
  FOLDER_TREE: "zee-index:folder-tree-v2:",
  FOLDER_CONTENT: "zee-index:folder-content-v3:",
  FILE_DETAILS: "gdrive:file-details-v2:",
  FOLDER_PATH: "zee-index:folder-path-v7:",
  AUDIO_COVER: "zee-index:audio-cover:",
  ADMIN_USERS: "zee-index:admins",
  ADMIN_EDITORS: "zee-index:editors",
  API_KEY_CACHE: "zee-index:api-key:",
  PROTECTED_FOLDER_IDS: "zee-index:protected-folder-ids",
} as const;

export const REDIS_TTL = {
  ACCESS_TOKEN: 3500,
  FOLDER_TREE: 3600,
  FOLDER_CONTENT: 3600,
  FOLDER_CONTENT_EMPTY: 5,
  FILE_DETAILS: 600,
  FOLDER_PATH: 3600,
  PROTECTED_FOLDER_IDS: 30,
  AUDIO_COVER: 7 * 24 * 3600,
} as const;

export const MEMORY_CACHE_KEYS = {
  FOLDER_CONTENT: "drive:folder:",
  FILE_DETAILS: "drive:file:",
} as const;

export const CRON_KEYS = {
  CONTENT_INDEX: "zee-index:cron-lock:content-index",
  STORAGE_CHECK: "zee-index:cron-lock:storage-check",
  WEEKLY_REPORT: "zee-index:cron-lock:weekly-report",
} as const;

export const CRON_LOCK_TTL_S = 300;

export const ERROR_MESSAGES = {
  INVALID_GRANT: "invalid_grant",
  SESSION_EXPIRED:
    "Google Drive session expired. Please re-run setup at /setup.",
  APP_NOT_CONFIGURED:
    "Application is not configured. Please run the Setup Wizard.",
  AUTH_FAILED: "Authentication failed",
  FILE_NOT_FOUND: "File not found on Google Drive.",
  FOLDER_DOWNLOAD_NOT_SUPPORTED: "Folders cannot be downloaded directly.",
  INVALID_FILE_ID: "Invalid fileId format.",
  MISSING_FILE_ID: "Missing fileId parameter.",
  ACCESS_DENIED: "Access Denied: File is protected.",
  DOWNLOAD_LIMIT_EXCEEDED: "Too many download requests. Please wait a moment.",
  RATE_LIMIT_EXCEEDED: "Too many requests. Please try again later.",
  INVALID_SHARE_TOKEN: "Invalid share token or authentication required.",
  SHARE_LINK_REVOKED: "This link has been revoked.",
  SHARE_MAX_USES_REACHED:
    "Maximum download/access limit for this link has been reached.",
  SHARE_DOWNLOAD_DISABLED: "Downloads are disabled for this file.",
  LOCAL_STORAGE_AUTH_REQUIRED: "Local Storage authentication required.",
  INTERNAL_SERVER_ERROR: "Internal Server Error.",
} as const;

/** Upper bound for a single file-request upload (2 GiB). */
export const FILE_REQUEST_MAX_BYTES = 2 * 1024 ** 3;

/** Upper bound for an archive served to the preview endpoint (50 MiB). */
export const ARCHIVE_PREVIEW_MAX_BYTES = 50 * 1024 * 1024;

/** Pinned Swagger UI bundle served from the docs endpoint. */
export const SWAGGER_UI_CDN =
  "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14";

/** Pinned Monaco editor build; the CSP allows exactly this version. */
export const MONACO_CDN = "https://cdn.jsdelivr.net/npm/monaco-editor@0.55.1";

export const RATE_LIMITS = {
  API: {
    LIMIT: 500,
    WINDOW: 60,
  },
  DOWNLOAD: {
    LIMIT: 100,
    WINDOW: 60 * 60,
  },
  AUTH: {
    LIMIT: 20,
    WINDOW: 60 * 5,
  },
  ADMIN: {
    LIMIT: 200,
    WINDOW: 60,
  },
  API_KEY: {
    LIMIT: 1000,
    WINDOW: 60,
  },
  /** Keys not checked recently, per IP; a valid one counts once per 5 min. */
  API_KEY_CHECK: {
    LIMIT: 30,
    WINDOW: 60,
  },
} as const;
