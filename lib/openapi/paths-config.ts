import { z } from "zod";
import { registry, ErrorResponseSchema } from "./schemas";

registry.registerPath({
  method: "get",
  path: "/api/config/public",
  tags: ["Config"],
  summary: "Get public configuration",
  description: "Returns the public application configuration.",
  responses: {
    200: {
      description: "Public app configuration",
      content: { "application/json": { schema: z.any() } },
    },
    500: {
      description: "Failed to fetch config",
      content: { "application/json": { schema: ErrorResponseSchema } },
    },
  },
});
