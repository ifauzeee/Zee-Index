import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { handleAuthRedirect } from "@/lib/auth-check";

describe("handleAuthRedirect", () => {
  it("keeps the query so share links survive signing in", () => {
    const response = handleAuthRedirect(
      new NextRequest("http://localhost/en/share/a?share_token=t&x=1"),
      "/en/share/a",
    );
    const location = new URL(response.headers.get("location")!);
    expect(location.searchParams.get("callbackUrl")).toBe(
      "/en/share/a?share_token=t&x=1",
    );
  });
});
