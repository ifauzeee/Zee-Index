import { BlockList, isIP, isIPv6 } from "node:net";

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

const cloudflare = new BlockList();
for (const range of CLOUDFLARE_RANGES) {
  const [base, bits] = range.split("/");
  cloudflare.addSubnet(base, Number(bits), isIPv6(base) ? "ipv6" : "ipv4");
}

function isInCloudflareRange(ip: string): boolean {
  const version = isIP(ip);
  return version !== 0 && cloudflare.check(ip, version === 6 ? "ipv6" : "ipv4");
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
