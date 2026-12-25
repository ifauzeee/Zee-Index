import { logger } from "@/lib/logger";
import { ImageResponse } from "next/og";
import { createPublicRoute } from "@/lib/api-middleware";
import { messagesFor } from "@/lib/messages";
import { clampOgTitle } from "@/lib/og-title";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

// Catalogue-style preview: paper background, serif headline, mono contents
// list. Fonts are fetched once per process and cached; if the fetch fails
// the image still renders with the default font.
const FONT_SOURCES = [
  {
    name: "Serif",
    weight: 400 as const,
    style: "normal" as const,
    url: "https://fonts.gstatic.com/s/ptserif/v19/EJRVQgYoZZY2vCFuvDFR.ttf",
  },
  {
    name: "Serif",
    weight: 700 as const,
    style: "normal" as const,
    url: "https://fonts.gstatic.com/s/ptserif/v19/EJRSQgYoZZY2vCFuvAnt65qV.ttf",
  },
  {
    name: "Serif",
    weight: 700 as const,
    style: "italic" as const,
    url: "https://fonts.gstatic.com/s/ptserif/v19/EJRQQgYoZZY2vCFuvAFT9gaQVy4.ttf",
  },
  {
    name: "Mono",
    weight: 400 as const,
    style: "normal" as const,
    url: "https://fonts.gstatic.com/s/ibmplexmono/v23/-F63fjptAgt5VM-kVkqdyU8n5ig.ttf",
  },
  {
    name: "Mono",
    weight: 700 as const,
    style: "normal" as const,
    url: "https://fonts.gstatic.com/s/ibmplexmono/v23/-F6qfjptAgt5VM-kVkqdyU8n3pQP8lc.ttf",
  },
];

type OgFont = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: "normal" | "italic";
};

let fontsPromise: Promise<OgFont[]> | null = null;

function loadFonts(): Promise<OgFont[]> {
  fontsPromise ??= Promise.all(
    FONT_SOURCES.map(async (font) => {
      const res = await fetch(font.url);
      if (!res.ok) throw new Error(`font fetch ${res.status}`);
      return {
        name: font.name,
        weight: font.weight,
        style: font.style,
        data: await res.arrayBuffer(),
      };
    }),
  ).catch((error: unknown) => {
    fontsPromise = null;
    logger.warn({ err: error }, "OG fonts unavailable, using default font");
    return [];
  });
  return fontsPromise;
}

const CONTENTS: Array<[string, string, string]> = [
  ["01", "Movies/", "128 items"],
  ["02", "Documents/", "64 items"],
  ["03", "Photos/", "2,431 items"],
  ["04", "backup-2026.zip", "1.4 GB"],
  ["05", "presentation.pdf", "8.2 MB"],
];

export const GET = createPublicRoute(
  async ({ request }) => {
    try {
      const { searchParams } = new URL(request.url);
      const title = clampOgTitle(searchParams.get("title"));
      const appName = process.env.NEXT_PUBLIC_APP_NAME || "Zee Index";
      const messages = messagesFor(searchParams.get("locale")).OgImage;
      const isDefaultTitle = title === appName;
      const fonts = await loadFonts();

      return new ImageResponse(
        <div
          style={{
            height: "100%",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            backgroundColor: "#f4f1ea",
            color: "#141310",
            padding: "48px 64px",
            fontFamily: "Serif",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              width: "1072px",
              borderBottom: "3px solid #141310",
              paddingBottom: "18px",
            }}
          >
            <div
              style={{
                fontSize: "26px",
                fontWeight: 700,
                letterSpacing: "0.14em",
              }}
            >
              {appName.toUpperCase()}
            </div>
            <div
              style={{
                fontFamily: "Mono",
                fontSize: "19px",
                color: "#6b675c",
                marginLeft: "auto",
              }}
            >
              zee-index.xyz
            </div>
          </div>

          <div
            style={{
              display: "flex",
              height: "400px",
              marginTop: "30px",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                width: "480px",
              }}
            >
              <div
                style={{
                  fontFamily: "Mono",
                  fontSize: "20px",
                  color: "#b3401e",
                  letterSpacing: "0.08em",
                  marginBottom: "20px",
                }}
              >
                GOOGLE DRIVE, CATALOGUED
              </div>
              {isDefaultTitle ? (
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <div
                    style={{
                      fontSize: "68px",
                      fontWeight: 700,
                      lineHeight: 1.02,
                    }}
                  >
                    Every file,
                  </div>
                  <div
                    style={{
                      fontSize: "68px",
                      fontWeight: 700,
                      lineHeight: 1.02,
                      fontStyle: "italic",
                    }}
                  >
                    in its place.
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    fontSize: "54px",
                    fontWeight: 700,
                    lineHeight: 1.08,
                  }}
                >
                  {title}
                </div>
              )}
              <div
                style={{
                  marginTop: "30px",
                  fontSize: "23px",
                  lineHeight: 1.5,
                  color: "#45423a",
                  width: "440px",
                }}
              >
                {`${messages.fileExplorer} · ${messages.secureAccess}`}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                width: "400px",
                marginLeft: "40px",
                borderLeft: "1px solid #c9c3b4",
                paddingLeft: "44px",
              }}
            >
              <div
                style={{
                  fontFamily: "Mono",
                  fontSize: "18px",
                  letterSpacing: "0.12em",
                  color: "#6b675c",
                  marginBottom: "14px",
                }}
              >
                CONTENTS
              </div>
              {CONTENTS.map(([no, name, meta]) => (
                <div
                  key={no}
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    padding: "11px 0",
                    borderBottom: "1px solid #d8d2c2",
                  }}
                >
                  <div
                    style={{
                      fontFamily: "Mono",
                      fontSize: "19px",
                      color: "#b3401e",
                      width: "52px",
                    }}
                  >
                    {no}
                  </div>
                  <div
                    style={{
                      fontFamily: "Mono",
                      fontSize: "24px",
                      fontWeight: 700,
                      flex: 1,
                    }}
                  >
                    {name}
                  </div>
                  <div
                    style={{
                      fontFamily: "Mono",
                      fontSize: "19px",
                      color: "#6b675c",
                    }}
                  >
                    {meta}
                  </div>
                </div>
              ))}
              <div
                style={{
                  marginTop: "20px",
                  fontFamily: "Mono",
                  fontSize: "18px",
                  color: "#6b675c",
                }}
              >
                — and everything else you own.
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              width: "1072px",
              borderTop: "1px solid #141310",
              paddingTop: "16px",
              fontFamily: "Mono",
              fontSize: "18px",
              color: "#45423a",
            }}
          >
            <div>SELF-HOSTED · OPEN SOURCE</div>
            <div style={{ marginLeft: "auto" }}>AGPL-3.0</div>
          </div>
        </div>,
        {
          width: 1200,
          height: 630,
          fonts,
        },
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Unknown OG image error";
      logger.error({ err: message }, "OG image generation failed");
      return new Response(`Failed to generate the image`, {
        status: 500,
      });
    }
  },
  // The Edge middleware rate limiter runs on a per-process in-memory KV
  // (Z2-10), so this Redis-backed limit is currently the effective one for
  // this route. Revisit once the middleware migrates to proxy.ts.
  { rateLimit: "API" },
);
