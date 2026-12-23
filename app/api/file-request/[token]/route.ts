import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { getFileRequest } from "@/lib/durable-data";

export const dynamic = "force-dynamic";

export const GET = createPublicRoute(
  async ({ params }) => {
    const { token } = params;
    try {
      const requestData = await getFileRequest(token);

      if (!requestData) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }

      if (Date.now() > requestData.expiresAt) {
        return NextResponse.json({ error: "Expired" }, { status: 410 });
      }

      return NextResponse.json({
        title: requestData.title,
        folderName: requestData.folderName,
        expiresAt: requestData.expiresAt,
      });
    } catch {
      return NextResponse.json(
        { error: "Internal Server Error" },
        { status: 500 },
      );
    }
  },
  { rateLimit: false },
);
