import { z } from "zod";
import { registry, ErrorResponseSchema } from "./schemas";

/*  Paths — Setup                                                      */
/* ------------------------------------------------------------------ */

registry.registerPath({
  method: "post",
  path: "/api/setup/finish",
  tags: ["Setup"],
  summary: "Complete initial setup",
  description:
    "Finishes the initial OAuth setup by exchanging the auth code for a refresh token and saving configuration.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            clientId: z.string().trim().optional(),
            clientSecret: z.string().trim().optional(),
            authCode: z.string().min(1),
            redirectUri: z.string().url(),
            rootFolderId: z.string().trim().optional(),
            setupToken: z.string().optional(),
            state: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "Setup completed",
      content: {
        "application/json": {
          schema: z.object({
            success: z.boolean(),
            restartNeeded: z.boolean(),
            manualConfigNeeded: z.boolean(),
            manualConfigData: z.any().nullable(),
            message: z.string(),
          }),
        },
      },
    },
    400: {
      description: "Invalid configuration or token exchange failed",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
    403: {
      description: "Forbidden",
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
  path: "/api/setup/status",
  tags: ["Setup"],
  summary: "Values already configured",
  description:
    "Which Google values the environment already has. The client secret itself is never returned.",
  responses: {
    200: {
      description: "Configured values",
      content: {
        "application/json": {
          schema: z.object({
            clientId: z.string().nullable(),
            rootFolderId: z.string().nullable(),
            hasClientSecret: z.boolean(),
          }),
        },
      },
    },
  },
});

registry.registerPath({
  method: "post",
  path: "/api/setup/prepare",
  tags: ["Setup"],
  summary: "Start the setup",
  description:
    "Keeps the values on the server for 10 minutes and returns the OAuth state. Needs the setup token on a new install, an admin session afterwards.",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            clientId: z.string().trim().max(512).optional(),
            clientSecret: z.string().trim().max(512).optional(),
            rootFolderId: z.string().trim().max(256).optional(),
            setupToken: z.string().trim().max(256).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: "OAuth state to send to Google",
      content: {
        "application/json": { schema: z.object({ state: z.string() }) },
      },
    },
    403: {
      description: "Wrong setup token or not an admin",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});
