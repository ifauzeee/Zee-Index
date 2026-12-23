import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { searchTMDB } from "@/lib/tmdb";
import { cleanMediaTitle } from "@/lib/utils";

const EPISODE_PATTERN = /\bS\d{1,2}[ ._-]?E\d{1,3}\b/i;

export const GET = createPublicRoute(
  async ({ request }) => {
    const { searchParams } = new URL(request.url);
    const filename = searchParams.get("filename");

    if (!filename) {
      return NextResponse.json(
        { error: "Filename is required" },
        { status: 400 },
      );
    }

    try {
      const { title, year } = cleanMediaTitle(filename);
      // Only names that look like a film or an episode leave the server, so
      // the names of private videos are not sent to TMDB.
      if (!year && !EPISODE_PATTERN.test(filename)) {
        return NextResponse.json(null);
      }
      const metadata = await searchTMDB(title, year);

      return NextResponse.json(metadata);
    } catch (error) {
      logger.error({ err: error }, "[API Metadata] Error");
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 },
      );
    }
  },
  // Each miss spends TMDB quota; results are cached in lib/tmdb (Z2-18).
  { rateLimit: "API" },
);
