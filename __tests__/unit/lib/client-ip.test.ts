import { describe, expect, it } from "vitest";
import { getClientIp } from "@/lib/client-ip";

describe("lib/client-ip", () => {
  it("uses the hop added by the nearest proxy, not the client-supplied first hop", () => {
    expect(
      getClientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.2" })),
    ).toBe("10.0.0.2");
  });

  it("keeps the last hop when the chain has more entries", () => {
    expect(
      getClientIp(
        new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3" }),
      ),
    ).toBe("3.3.3.3");
  });

  it("ignores empty hops in the chain", () => {
    expect(
      getClientIp(new Headers({ "x-forwarded-for": "6.6.6.6, , 10.0.0.2" })),
    ).toBe("10.0.0.2");
  });

  it("falls back to x-real-ip when there is no x-forwarded-for", () => {
    expect(getClientIp(new Headers({ "x-real-ip": "1.2.3.4" }))).toBe(
      "1.2.3.4",
    );
  });

  it("falls back to the loopback address when no proxy header is present", () => {
    expect(getClientIp(new Headers())).toBe("127.0.0.1");
  });

  it("falls back to the loopback address when the proxy headers are blank", () => {
    expect(
      getClientIp(new Headers({ "x-forwarded-for": "  ", "x-real-ip": "  " })),
    ).toBe("127.0.0.1");
  });

  it("skips Cloudflare hops so the real client, not the edge, is recorded", () => {
    // Cloudflare appends its own edge address; the visitor is the hop before it.
    expect(
      getClientIp(
        new Headers({ "x-forwarded-for": "203.0.113.9, 172.70.10.20" }),
      ),
    ).toBe("203.0.113.9");
  });

  it("never trusts a spoofed left-most hop when only Cloudflare is in the chain", () => {
    expect(
      getClientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 162.158.1.1" })),
    ).toBe("1.2.3.4");
  });

  it("keeps an IPv6 visitor and only drops the Cloudflare IPv6 edge", () => {
    expect(
      getClientIp(
        new Headers({
          "x-forwarded-for": "2001:db8::5, 2606:4700:10::6816:1",
        }),
      ),
    ).toBe("2001:db8::5");
  });

  it("compares IPv6 ranges bit by bit", () => {
    const via = (edge: string) =>
      getClientIp(new Headers({ "x-forwarded-for": `203.0.113.9, ${edge}` }));

    // 2a06:98c0::/29 ends at 2a06:98c7.
    expect(via("2a06:98c7::1")).toBe("203.0.113.9");
    expect(via("2a06:98c8::1")).toBe("2a06:98c8::1");
    expect(via("2a06:1::1")).toBe("2a06:1::1");
  });
});
