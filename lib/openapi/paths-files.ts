import { z } from "zod";
import {
  registry,
  BulkDeleteBodySchema,
  BulkMoveBodySchema,
  CopyBodySchema,
  CreateFolderBodySchema,
  DeleteBodySchema,
  ErrorResponseSchema,
  FilesQuerySchema,
  FileUpdateBodySchema,
  FileUploadQuerySchema,
  MoveBodySchema,
  PaginatedFilesSchema,
  RenameBodySchema,
} from "./schemas";

/* ------------------------------------------------------------------ */
/*  Paths — Files                                                     */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "get",
  path: "/api/files",
  tags: ["Files"],
  summary: "List files in a folder",
  description:
    "Returns a paginated list of files and folders. `share_token` opens a shared folder.",
  request: {
    query: FilesQuerySchema,
  },
  responses: {
    200: {
      description: "Paginated file list",
      content: { "application/json": { schema: PaginatedFilesSchema } },
    },
    400: {
      description: "Invalid query parameters",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/files/delete",
  tags: ["Files"],
  summary: "Delete a file",
  description:
    "Moves a Google Drive file to the trash. Files in any other storage are deleted permanently. Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: DeleteBodySchema } },
    },
  },
  responses: {
    200: {
      description: "File deleted successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    400: {
      description: "Invalid request body",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/files/rename",
  tags: ["Files"],
  summary: "Rename a file",
  description:
    "Renames a file or folder in the storage backend. Editor or Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: RenameBodySchema } },
    },
  },
  responses: {
    200: {
      description: "File renamed successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    400: {
      description: "Invalid request body",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/files/move",
  tags: ["Files"],
  summary: "Move a file",
  description: "Moves a file to a different folder. Editor or Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: MoveBodySchema } },
    },
  },
  responses: {
    200: {
      description: "File moved successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    400: {
      description: "Invalid request body",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/files/copy",
  tags: ["Files"],
  summary: "Copy a file",
  description: "Creates a copy of a file in the target folder. Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: CopyBodySchema } },
    },
  },
  responses: {
    200: {
      description: "File copied successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    400: {
      description: "Invalid request body",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

/*  Paths — Files — Upload                                             */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "post",
  path: "/api/files/upload",
  tags: ["Files"],
  summary: "Upload a file",
  description:
    "Two steps. `type=init` takes the JSON body below and returns `uploadUrl`. `type=chunk` takes that URL, a raw binary body and a `Content-Range` header, until the status is `completed`. Editor or Admin only.",
  request: {
    query: FileUploadQuerySchema,
    body: {
      required: false,
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1),
            mimeType: z.string().min(1),
            parentId: z.string().min(1),
            size: z.number().nonnegative(),
          }),
        },
        "application/octet-stream": {
          schema: z.string().openapi({ format: "binary" }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Upload URL (init) or completion status (chunk)",
      content: {
        "application/json": {
          schema: z
            .object({
              uploadUrl: z.string().optional(),
              status: z.string().optional(),
              file: z.any().optional(),
            })
            .or(z.object({ status: z.literal("partial") })),
        },
      },
    },
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

/* ------------------------------------------------------------------ */
/*  Paths — Files — Update                                             */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "post",
  path: "/api/files/update",
  tags: ["Files"],
  summary: "Update file content",
  description:
    "Overwrites the content of an existing file in Google Drive. Editor or Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: FileUpdateBodySchema } },
    },
  },
  responses: {
    200: {
      description: "File updated successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean(), file: z.any() }),
        },
      },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "patch",
  path: "/api/files/update-media",
  tags: ["Files"],
  summary: "Update file media content",
  description:
    "Updates a file's binary content via multipart/form-data. Admin only.",
  request: {
    body: {
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: z.string().openapi({ format: "binary" }),
            fileId: z.string(),
            parentId: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Media updated successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean(), data: z.any() }),
        },
      },
    },
    400: {
      description: "Missing file or fileId",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

/* ------------------------------------------------------------------ */
/*  Paths — Files — Bulk Operations                                    */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "post",
  path: "/api/files/bulk-delete",
  tags: ["Files"],
  summary: "Bulk delete files",
  description: "Moves multiple Google Drive files to the trash. Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: BulkDeleteBodySchema } },
    },
  },
  responses: {
    200: {
      description: "All files deleted",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean(), message: z.string() }),
        },
      },
    },
    207: {
      description: "Partial success — some files failed to delete",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean(), message: z.string() }),
        },
      },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/files/bulk-move",
  tags: ["Files"],
  summary: "Bulk move files",
  description:
    "Moves multiple files to a different folder. Editor or Admin only.",
  request: {
    body: {
      content: { "application/json": { schema: BulkMoveBodySchema } },
    },
  },
  responses: {
    200: {
      description: "All files moved successfully",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean(), message: z.string() }),
        },
      },
    },
    207: {
      description: "Partial success — some files failed to move",
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            failed: z.number(),
            message: z.string(),
          }),
        },
      },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

/* ------------------------------------------------------------------ */
/*  Paths — Files — Folder Create / Revisions                          */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "post",
  path: "/api/folder/create",
  tags: ["Files"],
  summary: "Create a folder",
  description:
    "Creates a folder in Google Drive, Dropbox or local storage. Editors only in folders they can open.",
  request: {
    body: {
      content: { "application/json": { schema: CreateFolderBodySchema } },
    },
  },
  responses: {
    200: {
      description: "Folder created successfully",
      content: {
        "application/json": { schema: z.any() },
      },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/files/{fileId}/revisions",
  tags: ["Files"],
  summary: "List file revisions",
  description: "Returns revision history for a file. Admin only.",
  request: {
    params: z.object({ fileId: z.string() }),
  },
  responses: {
    200: {
      description: "List of revisions",
      content: {
        "application/json": { schema: z.any() },
      },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/files/{fileId}/revisions/{revisionId}",
  tags: ["Files"],
  summary: "Download a file revision",
  description:
    "Streams the content of one revision. Admin only. Google Docs, Sheets and Slides revisions have no content to download.",
  request: {
    params: z.object({ fileId: z.string(), revisionId: z.string() }),
  },
  responses: {
    200: {
      description: "Revision content",
      content: {
        "application/octet-stream": {
          schema: z.string().openapi({ format: "binary" }),
        },
      },
    },
    400: {
      description: "Invalid id",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    502: {
      description: "Google Drive refused the download",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

/* ------------------------------------------------------------------ */
