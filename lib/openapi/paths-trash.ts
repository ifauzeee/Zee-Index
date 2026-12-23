import { z } from "zod";
import { driveIdSchema } from "@/lib/drive/ids";
import { registry, ErrorResponseSchema } from "./schemas";

/*  Paths — Trash                                                      */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "get",
  path: "/api/trash",
  tags: ["Trash"],
  summary: "List trashed files",
  description:
    "Returns trashed files that were inside the configured root or a registered drive. Admin only.",
  responses: {
    200: {
      description: "Trashed files list",
      content: { "application/json": { schema: z.any() } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/trash",
  tags: ["Trash"],
  summary: "Restore from trash",
  description: "Restores a file or multiple files from the trash. Admin only.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            fileId: driveIdSchema.optional(),
            fileIds: z.array(driveIdSchema).min(1).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Files restored",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    502: {
      description: "Google Drive refused some of the files, listed in `failed`",
      content: {
        "application/json": {
          schema: z.object({ error: z.string(), failed: z.array(z.string()) }),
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
  method: "delete",
  path: "/api/trash",
  tags: ["Trash"],
  summary: "Delete permanently from trash",
  description:
    "Permanently deletes a file or multiple files from the trash. Admin only.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            fileId: driveIdSchema.optional(),
            fileIds: z.array(driveIdSchema).min(1).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Files permanently deleted",
      content: {
        "application/json": {
          schema: z.object({ success: z.boolean() }),
        },
      },
    },
    502: {
      description: "Google Drive refused some of the files, listed in `failed`",
      content: {
        "application/json": {
          schema: z.object({ error: z.string(), failed: z.array(z.string()) }),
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
