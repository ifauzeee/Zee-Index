import { logger } from "@/lib/logger";
import { ImageResponse } from "next/og";
import { createPublicRoute } from "@/lib/api-middleware";
import { messagesFor } from "@/lib/messages";
import { clampOgTitle } from "@/lib/og-title";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const FILES = [
  { name: "Movies", meta: "128 items", color: "#f59e0b", folder: true },
  { name: "Documents", meta: "64 items", color: "#3b82f6", folder: true },
  { name: "Photos", meta: "2,431 items", color: "#10b981", folder: true },
  { name: "backup-2026.zip", meta: "1.4 GB", color: "#a78bfa", folder: false },
  { name: "presentation.pdf", meta: "8.2 MB", color: "#f87171", folder: false },
];

export const GET = createPublicRoute(
  async ({ request }) => {
    try {
      const { searchParams } = new URL(request.url);
      const title = clampOgTitle(searchParams.get("title"));
      const appName = process.env.NEXT_PUBLIC_APP_NAME || "Zee Index";
      const messages = messagesFor(searchParams.get("locale")).OgImage;
      const isDefaultTitle = title === appName;

      return new ImageResponse(
        <div
          style={{
            height: "100%",
            width: "100%",
            display: "flex",
            backgroundColor: "#070b14",
            backgroundImage:
              "radial-gradient(circle at 85% 15%, rgba(59,130,246,0.35) 0%, rgba(7,11,20,0) 55%), radial-gradient(circle at 10% 90%, rgba(16,185,129,0.18) 0%, rgba(7,11,20,0) 50%)",
            color: "white",
            padding: "64px 72px",
            fontFamily: "sans-serif",
          }}
        >
          {/* Left: branding */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              width: "520px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "18px",
                marginBottom: "36px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "76px",
                  height: "76px",
                  borderRadius: "20px",
                  background:
                    "linear-gradient(135deg, #60a5fa 0%, #2563eb 100%)",
                  boxShadow: "0 16px 40px rgba(37,99,235,0.45)",
                }}
              >
                <svg
                  width="44"
                  height="44"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="white"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
              </div>
              <div
                style={{
                  fontSize: "30px",
                  fontWeight: "800",
                  letterSpacing: "-0.02em",
                }}
              >
                {appName}
              </div>
            </div>

            <div
              style={{
                fontSize: isDefaultTitle ? "62px" : "52px",
                fontWeight: "900",
                lineHeight: "1.08",
                letterSpacing: "-0.03em",
                marginBottom: "22px",
              }}
            >
              {isDefaultTitle
                ? "Your Google Drive, beautifully indexed."
                : title}
            </div>

            <div
              style={{
                fontSize: "24px",
                color: "#94a3b8",
                lineHeight: "1.45",
                marginBottom: "38px",
              }}
            >
              {messages.fileExplorer} · {messages.secureAccess}
            </div>

            <div style={{ display: "flex", gap: "12px" }}>
              {["Streaming", "Search", "Sharing"].map((chip) => (
                <div
                  key={chip}
                  style={{
                    display: "flex",
                    padding: "10px 20px",
                    borderRadius: "999px",
                    border: "1px solid rgba(148,163,184,0.35)",
                    backgroundColor: "rgba(15,23,42,0.7)",
                    fontSize: "19px",
                    fontWeight: "600",
                    color: "#cbd5e1",
                  }}
                >
                  {chip}
                </div>
              ))}
            </div>
          </div>

          {/* Right: file explorer mockup */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: "440px",
              marginLeft: "48px",
              alignSelf: "center",
              borderRadius: "24px",
              border: "1px solid rgba(148,163,184,0.25)",
              backgroundColor: "rgba(15,23,42,0.92)",
              boxShadow: "0 32px 80px rgba(0,0,0,0.55)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "18px 24px",
                borderBottom: "1px solid rgba(148,163,184,0.18)",
              }}
            >
              {["#f87171", "#fbbf24", "#34d399"].map((dot) => (
                <div
                  key={dot}
                  style={{
                    width: "14px",
                    height: "14px",
                    borderRadius: "50%",
                    backgroundColor: dot,
                  }}
                />
              ))}
              <div
                style={{
                  display: "flex",
                  marginLeft: "14px",
                  padding: "7px 16px",
                  borderRadius: "999px",
                  backgroundColor: "rgba(148,163,184,0.14)",
                  fontSize: "17px",
                  color: "#94a3b8",
                }}
              >
                zee-index.xyz
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                padding: "14px 18px 20px",
              }}
            >
              {FILES.map((file) => (
                <div
                  key={file.name}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                    padding: "13px 12px",
                    borderBottom: "1px solid rgba(148,163,184,0.10)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: "44px",
                      height: "44px",
                      borderRadius: "12px",
                      backgroundColor: `${file.color}26`,
                    }}
                  >
                    <svg
                      width="26"
                      height="26"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={file.color}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {file.folder ? (
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                      ) : (
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6" />
                      )}
                    </svg>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      flex: 1,
                    }}
                  >
                    <div style={{ fontSize: "21px", fontWeight: "700" }}>
                      {file.name}
                    </div>
                    <div style={{ fontSize: "16px", color: "#64748b" }}>
                      {file.meta}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>,
        {
          width: 1200,
          height: 630,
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
