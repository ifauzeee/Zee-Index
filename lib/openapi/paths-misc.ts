import { z } from "zod";
import { registry, ErrorResponseSchema } from "./schemas";

/*  Paths — Misc                                                       */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "get",
  path: "/api/manual-drives",
  tags: ["Misc"],
  summary: "List manual drives",
  description:
    "Returns the manually configured drives the caller may open. No auth required; drives with a password are left out until the caller has access.",
  responses: {
    200: {
      description: "Manual drives list",
      content: {
        "application/json": {
          schema: z.array(
            z.object({
              id: z.string(),
              name: z.string().optional(),
              isProtected: z.boolean().optional(),
            }),
          ),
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
  method: "get",
  path: "/api/datausage",
  tags: ["Misc"],
  summary: "Get storage data usage",
  description: "Returns the total storage usage in bytes.",
  responses: {
    200: {
      description: "Storage usage",
      content: {
        "application/json": {
          schema: z.object({ totalUsage: z.number() }),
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
  method: "get",
  path: "/api/storage-details",
  tags: ["Misc"],
  summary: "Get storage details",
  description:
    "Returns detailed storage information including largest files and usage breakdown. Public with session-aware filtering (non-admin sees only unrestricted files).",
  responses: {
    200: {
      description: "Storage details",
      content: { "application/json": { schema: z.any() } },
    },
    500: {
      description: "Internal server error",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/docs",
  tags: ["Misc"],
  summary: "API documentation page",
  description: "Swagger UI for this document. Needs a session.",
  responses: {
    200: {
      description: "HTML page",
      content: { "text/html": { schema: z.string() } },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/docs/openapi",
  tags: ["Misc"],
  summary: "OpenAPI document",
  description: "This document as JSON. Needs a session.",
  responses: {
    200: {
      description: "OpenAPI 3.0 document",
      content: {
        "application/json": { schema: z.record(z.string(), z.any()) },
      },
    },
  },
});

registry.registerPath({
  method: "get",
  path: "/api/og",
  tags: ["Misc"],
  summary: "Social preview image",
  description: "Renders the 1200x630 image used in link previews.",
  request: {
    query: z.object({
      title: z.string().optional(),
      locale: z.enum(["en", "id", "zh-TW"]).optional(),
    }),
  },
  responses: {
    200: {
      description: "PNG image",
      content: {
        "image/png": { schema: z.string().openapi({ format: "binary" }) },
      },
    },
  },
});
