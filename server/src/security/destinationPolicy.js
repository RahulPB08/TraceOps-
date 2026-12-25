import dns from "node:dns/promises";
import net from "node:net";
import { UPTIME_LIMITS } from "../config/uptimeDefaults.js";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.internal",
  "instance-data"
]);

const DEFAULT_PUBLIC_PORTS = new Set([80, 443]);

export class DestinationBlockedError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DestinationBlockedError";
    this.code = code;
  }
}

function parseIpv4Octets(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function isCloudMetadataIpv4(octets) {
  return octets[0] === 169 && octets[1] === 254;
}

function isBlockedIpv4(octets) {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified / current network
  if (a === 10) return true; // 10.0.0.0/8 RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC 1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

function expandIpv6(ip) {
  let normalized = ip.toLowerCase();
  const zoneIdx = normalized.indexOf("%");
  if (zoneIdx !== -1) {
    normalized = normalized.slice(0, zoneIdx);
  }

  // Handle trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1)
  if (normalized.includes(".")) {
    const lastColon = normalized.lastIndexOf(":");
    const v4Part = normalized.slice(lastColon + 1);
    const octets = parseIpv4Octets(v4Part);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 2 && missing < 0) || (halves.length === 1 && missing !== 0)) {
    return null;
  }

  const groups = [...left, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...right];
  if (groups.length !== 8) return null;

  const nums = groups.map((g) => {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return NaN;
    return parseInt(g, 16);
  });
  return nums.some(Number.isNaN) ? null : nums;
}

export function classifyIpAddress(rawIp) {
  const version = net.isIP(rawIp);
  if (version === 4) {
    const octets = parseIpv4Octets(rawIp);
    if (!octets) return { allowed: false, reason: "malformed_ip", isMetadata: false };
    const isMetadata = isCloudMetadataIpv4(octets);
    if (isBlockedIpv4(octets)) {
      return {
        allowed: false,
        reason: isMetadata ? "metadata_ip" : "non_public_ipv4",
        isMetadata
      };
    }
    return { allowed: true, reason: "public_ipv4", isMetadata: false };
  }

  if (version === 6) {
    const groups = expandIpv6(rawIp);
    if (!groups) return { allowed: false, reason: "malformed_ip", isMetadata: false };

    const allZero = groups.every((g) => g === 0);
    if (allZero) return { allowed: false, reason: "unspecified_ipv6", isMetadata: false };

    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isLoopback) return { allowed: false, reason: "loopback_ipv6", isMetadata: false };

    // IPv4-mapped IPv6 ::ffff:0:0/96
    const isV4Mapped =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff;
    if (isV4Mapped) {
      const octets = [
        (groups[6] >> 8) & 0xff,
        groups[6] & 0xff,
        (groups[7] >> 8) & 0xff,
        groups[7] & 0xff
      ];
      const isMetadata = isCloudMetadataIpv4(octets);
      if (isBlockedIpv4(octets)) {
        return {
          allowed: false,
          reason: isMetadata ? "metadata_ip" : "mapped_non_public_ipv4",
          isMetadata
        };
      }
      return { allowed: true, reason: "mapped_public_ipv4", isMetadata: false };
    }

    // 6to4 (2002::/16) embeds an IPv4 address in groups 1-2; judge it by that address.
    if (groups[0] === 0x2002) {
      const octets = [
        (groups[1] >> 8) & 0xff,
        groups[1] & 0xff,
        (groups[2] >> 8) & 0xff,
        groups[2] & 0xff
      ];
      if (isBlockedIpv4(octets)) {
        const isMetadata = isCloudMetadataIpv4(octets);
        return {
          allowed: false,
          reason: isMetadata ? "metadata_ip" : "sixtofour_non_public_ipv4",
          isMetadata
        };
      }
    }

    // Teredo (2001:0000::/32) tunnels to an obfuscated IPv4 endpoint; never a valid probe target.
    if (groups[0] === 0x2001 && groups[1] === 0x0000) {
      return { allowed: false, reason: "teredo_ipv6", isMetadata: false };
    }

    // AWS IPv6 metadata fd00:ec2::254
    const isAwsMetadataV6 =
      groups[0] === 0xfd00 &&
      groups[1] === 0x0ec2 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0 &&
      groups[6] === 0 &&
      groups[7] === 0x0254;
    if (isAwsMetadataV6) {
      return { allowed: false, reason: "metadata_ip", isMetadata: true };
    }

    // NAT64 well-known / local-use, discard, documentation, ULA, link-local, site-local, multicast
    if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
      return { allowed: false, reason: "nat64_ipv6", isMetadata: false };
    }
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
      return { allowed: false, reason: "discard_ipv6", isMetadata: false };
    }
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
      return { allowed: false, reason: "doc_ipv6", isMetadata: false };
    }
    if ((groups[0] & 0xfe00) === 0xfc00) {
      return { allowed: false, reason: "private_ipv6", isMetadata: false };
    }
    if ((groups[0] & 0xffc0) === 0xfe80) {
      return { allowed: false, reason: "link_local_ipv6", isMetadata: false };
    }
    if ((groups[0] & 0xffc0) === 0xfec0) {
      return { allowed: false, reason: "site_local_ipv6", isMetadata: false };
    }
    if ((groups[0] & 0xff00) === 0xff00) {
      return { allowed: false, reason: "multicast_ipv6", isMetadata: false };
    }

    return { allowed: true, reason: "public_ipv6", isMetadata: false };
  }

  return { allowed: false, reason: "invalid_ip", isMetadata: false };
}

function getEffectivePort(parsedUrl) {
  if (parsedUrl.port) return Number(parsedUrl.port);
  return parsedUrl.protocol === "https:" ? 443 : 80;
}

function normalizeHostname(hostname) {
  const lower = hostname.toLowerCase();
  const unbracketed = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
  return unbracketed.replace(/\.+$/, "");
}

function looksLikeAlternativeIpv4(hostname) {
  // Reject integer (2130706433), hex (0x7f000001), octal (0177.0.0.1), or shorthand (127.1).
  if (/^0x[0-9a-f]+$/i.test(hostname)) return true;
  if (/^[0-9]+$/.test(hostname)) return true;
  if (/^[0-9.x]+$/i.test(hostname) && hostname.includes(".")) {
    const octets = parseIpv4Octets(hostname);
    return octets === null;
  }
  return false;
}

/**
 * Parses a comma-separated list of exact development origins (scheme + host + port).
 * Silently ignores everything in production mode.
 */
export function parseDevAllowlist(rawAllowlist = "", nodeEnv = "production") {
  if (nodeEnv === "production" || !rawAllowlist) {
    return new Set();
  }

  const origins = new Set();
  for (const entry of String(rawAllowlist).split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (parsed.username || parsed.password) continue;
      const host = normalizeHostname(parsed.hostname);
      const port = getEffectivePort(parsed);
      if (BLOCKED_HOSTNAMES.has(host) && host !== "localhost") continue;
      if (net.isIP(host) && classifyIpAddress(host).isMetadata) continue;
      origins.add(`${parsed.protocol}//${host}:${port}`);
    } catch {
      // Skip malformed allowlist entries rather than weakening validation.
    }
  }
  return origins;
}

export function createDestinationPolicy({
  nodeEnv = process.env.NODE_ENV || "development",
  devAllowlist = "",
  lookupImpl = (hostname) => dns.lookup(hostname, { all: true, verbatim: true })
} = {}) {
  const allowlist = parseDevAllowlist(devAllowlist, nodeEnv);

  function parseAndValidateUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) {
      throw new DestinationBlockedError("INVALID_URL", "Target URL is required");
    }
    if (rawUrl.length > UPTIME_LIMITS.MAX_URL_LENGTH) {
      throw new DestinationBlockedError(
        "URL_TOO_LONG",
        `Target URL must not exceed ${UPTIME_LIMITS.MAX_URL_LENGTH} characters`
      );
    }

    let parsed;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new DestinationBlockedError("INVALID_URL", "Target URL is malformed");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new DestinationBlockedError(
        "UNSUPPORTED_SCHEME",
        "Only HTTP and HTTPS target URLs are supported"
      );
    }

    if (parsed.username || parsed.password) {
      throw new DestinationBlockedError(
        "CREDENTIALS_NOT_ALLOWED",
        "Embedded URL credentials are not allowed"
      );
    }

    const hostname = normalizeHostname(parsed.hostname);
    if (!hostname) {
      throw new DestinationBlockedError("INVALID_URL", "Target URL hostname is missing");
    }

    if (looksLikeAlternativeIpv4(hostname)) {
      throw new DestinationBlockedError(
        "AMBIGUOUS_IP",
        "Ambiguous or alternative IP representations are not allowed"
      );
    }

    const port = getEffectivePort(parsed);
    const originKey = `${parsed.protocol}//${hostname}:${port}`;
    const isDevAllowed = nodeEnv !== "production" && allowlist.has(originKey);

    if (!isDevAllowed) {
      if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost")) {
        throw new DestinationBlockedError(
          "BLOCKED_HOSTNAME",
          "Target hostname is blocked by destination security policy"
        );
      }

      if (!DEFAULT_PUBLIC_PORTS.has(port)) {
        throw new DestinationBlockedError(
          "DISALLOWED_PORT",
          "Only ports 80 and 443 are allowed for active monitoring"
        );
      }

      if (net.isIP(hostname)) {
        const verdict = classifyIpAddress(hostname);
        if (!verdict.allowed) {
          throw new DestinationBlockedError(
            "BLOCKED_IP",
            "Target IP address is blocked by destination security policy"
          );
        }
      }
    } else if (hostname === "metadata.google.internal" || hostname === "metadata.internal") {
      throw new DestinationBlockedError(
        "METADATA_BLOCKED",
        "Cloud metadata endpoints are always blocked"
      );
    }

    return {
      url: parsed,
      hostname,
      port,
      protocol: parsed.protocol,
      isDevAllowed
    };
  }

  async function resolveAndValidateDestination(rawUrl) {
    const validated = parseAndValidateUrl(rawUrl);

    if (net.isIP(validated.hostname)) {
      const verdict = classifyIpAddress(validated.hostname);
      if (verdict.isMetadata) {
        throw new DestinationBlockedError(
          "METADATA_BLOCKED",
          "Cloud metadata endpoints are always blocked"
        );
      }
      if (!validated.isDevAllowed && !verdict.allowed) {
        throw new DestinationBlockedError(
          "BLOCKED_IP",
          "Target IP address is blocked by destination security policy"
        );
      }
      return {
        ...validated,
        address: validated.hostname,
        family: net.isIP(validated.hostname)
      };
    }

    const records = await lookupImpl(validated.hostname);
    if (!Array.isArray(records) || records.length === 0) {
      const err = new Error("No DNS records found for hostname");
      err.code = "ENOTFOUND";
      throw err;
    }

    // Validate EVERY resolved address to defend against mixed public/private DNS rebinding.
    for (const record of records) {
      const verdict = classifyIpAddress(record.address);
      if (verdict.isMetadata) {
        throw new DestinationBlockedError(
          "METADATA_BLOCKED",
          "Resolved cloud metadata endpoint is blocked"
        );
      }
      if (!validated.isDevAllowed && !verdict.allowed) {
        throw new DestinationBlockedError(
          "BLOCKED_RESOLVED_IP",
          "Hostname resolved to a prohibited network address"
        );
      }
    }

    return {
      ...validated,
      address: records[0].address,
      family: records[0].family || net.isIP(records[0].address)
    };
  }

  return {
    parseAndValidateUrl,
    resolveAndValidateDestination,
    isDevAllowlistActive: allowlist.size > 0
  };
}
