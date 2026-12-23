import { z } from "zod";
import { registry, ErrorResponseSchema } from "./schemas";

/*  Paths — Search                                                     */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "get",
  path: "/api/search",
  tags: ["Search"],
  summary: "Search files",
  description:
    "Searches files in Google Drive by name, mimeType, date range, or size.",
  request: {
    query: z.object({
      q: z.string().optional(),
      folderId: z.string().optional(),
      searchType: z.enum(["name", "fullText"]).optional(),
      mimeType: z.string().optional(),
      modifiedTime: z.string().optional(),
      minSize: z.string().optional(),
      share_token: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Search results",
      content: {
        "application/json": {
          schema: z.object({
            files: z.array(z.any()),
            nextPageToken: z.string().nullable(),
          }),
        },
      },
    },
    400: {
      description: "Search criteria required",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/search/global",
  tags: ["Search"],
  summary: "Global search across all drives",
  description:
    "Searches across all descendant folders and merged index results.",
  request: {
    query: z.object({
      q: z.string().optional(),
      searchType: z.enum(["name", "fullText"]).optional(),
      mimeType: z.string().optional(),
      modifiedTime: z.string().optional(),
      minSize: z.string().optional(),
    }),
  },
  responses: {
    200: {
      description: "Global search results",
      content: {
        "application/json": {
          schema: z.object({ files: z.array(z.any()) }),
        },
      },
    },
    400: {
      description: "Search term required",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    401: {
      description: "Authentication required",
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
  path: "/api/search/index",
  tags: ["Search"],
  summary: "Index document contents",
  description: "Indexes one file, or every file waiting for it. Admin only.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            fileId: z.string().min(1).optional(),
            all: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Result for the file, or the totals",
      content: {
        "application/json": {
          schema: z.union([
            z.object({
              indexed: z.boolean(),
              fileId: z.string(),
              fileName: z.string(),
            }),
            z.object({
              indexed: z.number(),
              skipped: z.number(),
              failed: z.number(),
            }),
          ]),
        },
      },
    },
    404: {
      description: "File not found in the index",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});
