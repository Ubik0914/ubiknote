// Is an IP address one we're willing to let the server fetch?
//
// The link-preview route fetches a URL the user supplies, which is a
// server-side request forgery primitive unless it is fenced in: without this,
// pasting `http://169.254.169.254/…` (or any address inside the deployment's
// own network) would have the server fetch it and hand the reply back to the
// browser. Everything outside the public internet is refused.
//
// Split out as pure functions so the ranges can be tested exhaustively without
// a network or DNS.

/** Parses dotted-quad IPv4 into a 32-bit number, or null when it isn't one. */
function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

function inV4Range(value: number, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const bits = Number(bitsRaw);
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) >>> 0 === (baseInt & mask) >>> 0;
}

// Everything that is not routable on the public internet, or that means
// something special to a host or a cloud provider.
const BLOCKED_V4 = [
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // carrier-grade NAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local — includes cloud metadata at 169.254.169.254
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // TEST-NET-1
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // TEST-NET-2
  "203.0.113.0/24", // TEST-NET-3
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved, incl. 255.255.255.255
];

/**
 * True when `ip` is a public, routable address the server may fetch. Anything
 * unparseable is refused too — an address we can't classify is not one we
 * should be connecting to.
 */
export function isPublicAddress(ip: string): boolean {
  const address = ip.trim().toLowerCase();
  if (!address) return false;

  // IPv4-mapped and IPv4-compatible IPv6 (::ffff:127.0.0.1) must be judged on
  // the address they actually reach, not waved through as "some IPv6".
  const mapped = /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return isPublicAddress(mapped[1]);

  if (address.includes(":")) return isPublicV6(address);

  const value = ipv4ToInt(address);
  if (value === null) return false;
  return !BLOCKED_V4.some((cidr) => inV4Range(value, cidr));
}

function isPublicV6(address: string): boolean {
  // Strip any zone index (fe80::1%eth0).
  const ip = address.split("%")[0];
  if (ip === "::" || ip === "::1") return false; // unspecified / loopback

  const groups = ip.split(":").filter((g) => g.length > 0);
  const first = groups[0] ?? "";
  const head = parseInt(first, 16);
  if (Number.isNaN(head)) return false;

  // fc00::/7 unique-local, fe80::/10 link-local, ff00::/8 multicast.
  if ((head & 0xfe00) === 0xfc00) return false;
  if ((head & 0xffc0) === 0xfe80) return false;
  if ((head & 0xff00) === 0xff00) return false;
  // 2001:db8::/32 documentation.
  if (head === 0x2001 && parseInt(groups[1] ?? "", 16) === 0x0db8) return false;

  return true;
}
