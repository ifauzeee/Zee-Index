import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { SWAGGER_UI_CDN } from "@/lib/constants";

export const dynamic = "force-dynamic";

// sha256 of the files in swagger-ui-dist@5.17.14, as published by jsDelivr and
// unpkg. Update them together with SWAGGER_UI_CDN.
const INTEGRITY = {
  css: "sha256-QBcPDuhZ0X+SExunBzKaiKBw5PZodNETZemnfSMvYRc=",
  bundle: "sha256-wuSp7wgUSDn/R8FCAgY+z+TlnnCk5xVKJr1Q2IDIi6E=",
  preset: "sha256-M7em9a/KxJAv35MoG+LS4S2xXyQdOEYG5ubRd0W3+G8=",
};

// Public at the route level; the proxy still requires a session for
// /api/docs because it is not in the public API list.
export const GET = createPublicRoute(
  async ({ request }) => {
    // The middleware generates a per-request nonce for the CSP it emits and
    // forwards it here so the scripts below can carry the matching attribute.
    const nonce = request.headers.get("x-nonce");
    const nonceAttr = nonce ? ` nonce="${nonce}"` : "";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Zee-Index API — Swagger UI</title>
  <link rel="stylesheet" href="${SWAGGER_UI_CDN}/swagger-ui.css" integrity="${INTEGRITY.css}" crossorigin />
  <style>
    html { box-sizing: border-box; }
    *, *::before, *::after { box-sizing: inherit; }
    body { margin: 0; background: #fafafa; }
    .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${SWAGGER_UI_CDN}/swagger-ui-bundle.js" integrity="${INTEGRITY.bundle}" crossorigin${nonceAttr}></script>
  <script src="${SWAGGER_UI_CDN}/swagger-ui-standalone-preset.js" integrity="${INTEGRITY.preset}" crossorigin${nonceAttr}></script>
  <script${nonceAttr}>
    SwaggerUIBundle({
      url: '/api/docs/openapi',
      dom_id: '#swagger-ui',
      deepLinking: true,
      presets: [
        SwaggerUIBundle.presets.apis,
        SwaggerUIStandalonePreset,
      ],
      plugins: [
        SwaggerUIBundle.plugins.DownloadUrl,
      ],
      layout: "StandaloneLayout",
    });
  </script>
</body>
</html>`;

    return new NextResponse(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  },
  { rateLimit: "API" },
);
