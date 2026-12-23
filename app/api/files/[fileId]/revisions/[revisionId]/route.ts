import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { getAccessToken } from "@/lib/drive";
import { isDriveId } from "@/lib/drive/ids";

export const dynamic = "force-dynamic";

export const GET = createAdminRoute(async ({ request, params }) => {
  const { fileId, revisionId } = params;
  if (!isDriveId(fileId) || !isDriveId(revisionId)) {
    return NextResponse.json({ error: "Invalid Drive id." }, { status: 400 });
  }

  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/revisions/${revisionId}?alt=media`,
    {
      headers: { Authorization: `Bearer ${await getAccessToken()}` },
      cache: "no-store",
      signal: request.signal,
    },
  );
  if (!response.ok || !response.body) {
    return NextResponse.json(
      { error: "Failed to download this revision." },
      { status: 502 },
    );
  }

  const headers = new Headers({
    "Content-Type": "application/octet-stream",
    // The file name comes from the link's `download` attribute.
    "Content-Disposition": "attachment",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  const length = response.headers.get("Content-Length");
  if (length) headers.set("Content-Length", length);
  return new Response(response.body, { headers });
});
