// @vitest-environment node
import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from "@asteasolutions/zod-to-openapi";
import { describe, expect, it, vi } from "vitest";
import type { ZodTypeAny } from "zod";

interface RouteOptions {
  bodySchema?: ZodTypeAny;
  querySchema?: ZodTypeAny;
}

// Hand back the schemas each route validates with instead of a handler.
vi.mock("@/lib/api-middleware", () => {
  const capture = (_handler: unknown, options: RouteOptions = {}) => options;
  return {
    createPublicRoute: capture,
    createUserRoute: capture,
    createEditorRoute: capture,
    createAdminRoute: capture,
    createCronRoute: capture,
  };
});
vi.mock("@/auth", () => ({ handlers: { GET: {}, POST: {} } }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/kv", () => ({ kv: {} }));

import { getOpenApiDocument } from "@/lib/openapi";

type Json = Record<string, unknown>;

const API_DIR = join(process.cwd(), "app", "api");
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

const routeFiles = readdirSync(API_DIR, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|[\\/])route\.tsx?$/.test(file))
  .map((file) => join(API_DIR, file));

/** `[id]` and `[...nextauth]` become `{id}` and `{nextauth}`. */
const toOpenApiPath = (file: string) =>
  `/api/${relative(API_DIR, file).split(sep).slice(0, -1).join("/")}`.replace(
    /\[(?:\.\.\.)?([^\]]+)\]/g,
    "{$1}",
  );

/** The schema as the document would show it. */
function toJsonSchema(schema: ZodTypeAny): Json {
  const registry = new OpenAPIRegistry();
  registry.registerPath({
    method: "post",
    path: "/x",
    request: { body: { content: { "application/json": { schema } } } },
    responses: {},
  });
  const doc = new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: { title: "", version: "" },
  });
  return bodyOf(doc.paths["/x"]?.post as unknown as Json) as Json;
}

function bodyOf(operation: Json | undefined): Json | undefined {
  const body = operation?.requestBody as
    { content: Record<string, { schema: Json }> } | undefined;
  return body?.content["application/json"]?.schema;
}

describe("OpenAPI document and routes", async () => {
  const paths = getOpenApiDocument().paths as unknown as Record<
    string,
    Record<string, Json>
  >;
  const routes = await Promise.all(
    routeFiles.map(async (file) => {
      const exported = (await import(file)) as Record<string, RouteOptions>;
      return {
        path: toOpenApiPath(file),
        methods: METHODS.filter((method) => method in exported),
        exported,
      };
    }),
  );

  it("documents exactly the operations that exist", () => {
    const actual = routes.flatMap(({ path, methods }) =>
      methods.map((method) => `${method} ${path}`),
    );
    const documented = Object.entries(paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(documented.sort()).toEqual(actual.sort());
  });

  const validated = routes.flatMap(({ path, methods, exported }) =>
    methods.map((method) => ({
      name: `${method} ${path}`,
      operation: paths[path]?.[method.toLowerCase()],
      options: exported[method],
    })),
  );

  it.each(validated.filter(({ options }) => options.bodySchema))(
    "$name documents the body it validates",
    ({ operation, options }) => {
      expect(bodyOf(operation)).toEqual(toJsonSchema(options.bodySchema!));
    },
  );

  it.each(validated.filter(({ options }) => options.querySchema))(
    "$name documents the query it validates",
    ({ operation, options }) => {
      const parameters = (operation?.parameters ?? []) as {
        in: string;
        name: string;
      }[];
      const shape = toJsonSchema(options.querySchema!).properties as Json;
      expect(
        parameters.filter((p) => p.in === "query").map((p) => p.name),
      ).toEqual(Object.keys(shape));
    },
  );
});
