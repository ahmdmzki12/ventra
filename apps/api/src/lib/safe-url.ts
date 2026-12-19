import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// SSRF protection for user-supplied URLs. The fetcher validates the address it actually connects to
// (see providers/fetcher.ts), so a hostname that resolves to a public address first and a private one later
// (DNS rebinding) is refused too. Every redirect is validated again.

export class UnsafeUrl extends Error {}

export function checkUrlSyntax(url: string): string {
  const u = url.trim();
  let p: URL;
  try {
    p = new URL(u);
  } catch {
    throw new UnsafeUrl("URL is not valid");
  }
  if (p.protocol !== "http:" && p.protocol !== "https:") throw new UnsafeUrl("only http/https URLs are allowed");
  if (!p.hostname) throw new UnsafeUrl("URL has no host");
  if (p.username || p.password) throw new UnsafeUrl("credentials in URL are not allowed");
  return u;
}

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (cloud metadata lives here)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b::", 96], // NAT64 (can reach IPv4 private space)
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

/** True when the address is not a public internet address (IPv4-mapped IPv6 is checked as IPv4). */
export function isBlockedIp(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return blocked.check(mapped[1]!, "ipv4");
  const v = isIP(ip);
  if (v === 4) return blocked.check(ip, "ipv4");
  if (v === 6) return blocked.check(ip, "ipv6");
  return true;
}

export type Resolver = (host: string) => Promise<string[]>;

export const systemResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Returns the validated addresses. Throws UnsafeUrl if any resolved address is non-public. */
export async function validatePublicUrl(url: string, resolver: Resolver = systemResolver): Promise<string[]> {
  const host = new URL(checkUrlSyntax(url)).hostname.replace(/^\[|\]$/g, "");
  let ips: string[];
  if (isIP(host)) ips = [host];
  else {
    try {
      ips = [...new Set(await resolver(host))].sort();
    } catch (e) {
      throw new UnsafeUrl(`host cannot be resolved (${(e as { code?: string }).code ?? "error"})`);
    }
  }
  if (!ips.length) throw new UnsafeUrl("host resolves to no address");
  if (ips.some(isBlockedIp)) throw new UnsafeUrl("URL resolves to a non-public address");
  return ips;
}
