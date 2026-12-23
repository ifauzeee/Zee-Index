import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { validateDownloadRequest } from "@/lib/services/download";
import { issueStreamToken } from "@/lib/unlock-tokens";

export const dynamic = "force-dynamic";

/** A link to one file that also works in players without our cookies. */
export const GET = createPublicRoute(
  async ({ request }) => {
    const { searchParams } = request.nextUrl;
    // A stream token must not renew itself, and a share link already works
    // outside the browser under its own rules.
    if (searchParams.has("stream_token") || searchParams.has("share_token")) {
      return NextResponse.json(
        { error: "This link cannot be exchanged for another one." },
        { status: 400 },
      );
    }

    const { context, error } = await validateDownloadRequest(request);
    if (error) {
      return NextResponse.json(
        { error: error.error },
        { status: error.status },
      );
    }

    const params = new URLSearchParams({
      fileId: context.fileId,
      stream_token: await issueStreamToken(context.fileId),
    });
    return NextResponse.json(
      { url: `/api/download?${params.toString()}` },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
  { rateLimit: false, permission: "files:read" },
);
