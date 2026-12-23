import { NextResponse } from "next/server";
import { createPublicRoute } from "@/lib/api-middleware";
import { isLocalUnlockValid } from "@/lib/unlock-tokens";

export const GET = createPublicRoute(
  async ({ request }) => {
    const cookie = request.cookies.get("local_storage_token");
    const authenticated = !!cookie && (await isLocalUnlockValid(cookie.value));
    return NextResponse.json({ authenticated });
  },
  { rateLimit: "API", includeSession: false },
);

export const dynamic = "force-dynamic";
