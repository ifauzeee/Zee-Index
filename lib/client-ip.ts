const CLOUDFLARE_RANGES = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

function parseIpv4(value: string): number[] | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (octets.some((n) => Number.isNaN(n) || n > 255)) return null;
  return octets;
}

/** True when `ip` is inside the given CIDR ranges (IPv4; IPv6 by prefix). */
export function isInCloudflareRange(ip: string): boolean {
  const ipv4 = parseIpv4(ip);
  for (const range of CLOUDFLARE_RANGES) {
    const [base, bitsRaw] = range.split("/");
    const bits = Number(bitsRaw);
    if (ipv4 && parseIpv4(base) && !base.includes(":")) {
      const target = parseIpv4(base)!;
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      const toInt = (o: number[]) =>
        ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
      if ((toInt(ipv4) & mask) >>> 0 === (toInt(target) & mask) >>> 0) {
        return true;
      }
    } else if (!ipv4 && base.includes(":")) {
      // IPv6: compare the leading hextets that the prefix covers.
      const normalize = (v: string) => v.toLowerCase().split(":");
      const a = normalize(ip);
      const b = normalize(base);
      const fullHextets = Math.floor(bits / 16);
      if (
        a.length >= fullHextets &&
        b.slice(0, fullHextets).every((h, i) => a[i] === h)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Resolve the client IP from the request headers.
 *
 * `x-forwarded-for` is a comma-separated chain built up by every proxy the
 * request passes through, so the left-most entry is client-controlled and
 * trivially spoofable. The right-most entry is the one appended by the nearest
 * hop, but behind Cloudflare that hop is the Cloudflare edge, not the visitor.
 * So the chain is walked from the right and the first non-Cloudflare hop is
 * used: a visitor cannot fake it because Cloudflare appends its own address
 * after anything the client sent. `x-real-ip` is the single-IP equivalent.
 */
export function getClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const hops = forwardedFor
      .split(",")
      .map((hop) => hop.trim())
      .filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i--) {
      if (!isInCloudflareRange(hops[i])) {
        return hops[i];
      }
    }
    // Every hop is Cloudflare (e.g. origin-to-origin traffic): keep the
    // nearest one rather than trusting the left-most, client-supplied entry.
    if (hops.length > 0) return hops[hops.length - 1];
  }

  const realIp = headers.get("x-real-ip");
  if (realIp) {
    const trimmed = realIp.trim();
    if (trimmed) return trimmed;
  }

  return "127.0.0.1";
}
