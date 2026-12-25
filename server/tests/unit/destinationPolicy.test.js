import { describe, expect, it, vi } from "vitest";
import {
  classifyIpAddress,
  createDestinationPolicy,
  DestinationBlockedError
} from "../../src/security/destinationPolicy.js";

describe("destinationPolicy SSRF protection", () => {
  it("classifies public and prohibited IPv4/IPv6/mapped addresses accurately", () => {
    expect(classifyIpAddress("93.184.216.34").allowed).toBe(true);
    expect(classifyIpAddress("2606:2800:220:1:248:1893:25c8:1946").allowed).toBe(true);

    // Loopback, private, CGNAT, link-local, metadata, unspecified, multicast, reserved
    for (const ip of [
      "127.0.0.1",
      "0.0.0.0",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "224.0.0.1",
      "240.0.0.1",
      "::1",
      "::",
      "fc00::1",
      "fd00:ec2::254",
      "fe80::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5"
    ]) {
      expect(classifyIpAddress(ip).allowed, `expected ${ip} to be blocked`).toBe(false);
    }

    expect(classifyIpAddress("169.254.169.254").isMetadata).toBe(true);
    expect(classifyIpAddress("::ffff:169.254.169.254").isMetadata).toBe(true);
    expect(classifyIpAddress("fd00:ec2::254").isMetadata).toBe(true);
  });

  it("blocks unsafe schemes, credentials, ambiguous IPs, localhost, and non-standard ports in production", async () => {
    const policy = createDestinationPolicy({
      nodeEnv: "production",
      devAllowlist: "http://127.0.0.1:5001", // Must be ignored in production!
      lookupImpl: vi.fn().mockResolvedValue([{ address: "93.184.216.34", family: 4 }])
    });

    for (const badUrl of [
      "file:///etc/passwd",
      "ftp://example.com/file",
      "gopher://example.com/",
      "http://user:pass@example.com/health",
      "http://localhost/health",
      "http://127.0.0.1/health",
      "http://127.0.0.1:5001/health",
      "http://2130706433/health",
      "http://0x7f000001/health",
      "http://0177.0.0.1/health",
      "http://127.1/health",
      "http://example.com:8080/health",
      "http://metadata.google.internal/computeMetadata/v1/"
    ]) {
      await expect(
        policy.resolveAndValidateDestination(badUrl),
        `expected ${badUrl} to be blocked`
      ).rejects.toBeInstanceOf(DestinationBlockedError);
    }
  });

  it("defends against mixed public+private DNS rebinding results", async () => {
    const lookupImpl = vi.fn().mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.99", family: 4 }
    ]);
    const policy = createDestinationPolicy({ nodeEnv: "production", lookupImpl });

    await expect(
      policy.resolveAndValidateDestination("https://rebind.example.com/health")
    ).rejects.toBeInstanceOf(DestinationBlockedError);
    expect(lookupImpl).toHaveBeenCalledTimes(1);
  });

  it("returns the pinned resolved public IP for valid HTTP/HTTPS URLs", async () => {
    const lookupImpl = vi.fn().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const policy = createDestinationPolicy({ nodeEnv: "production", lookupImpl });

    const dest = await policy.resolveAndValidateDestination("https://api.example.com/health");
    expect(dest.hostname).toBe("api.example.com");
    expect(dest.address).toBe("93.184.216.34");
    expect(dest.port).toBe(443);
    expect(dest.isDevAllowed).toBe(false);
  });

  it("allows only exact scheme+host+port entries from devAllowlist outside production and still blocks metadata", async () => {
    const policy = createDestinationPolicy({
      nodeEnv: "development",
      devAllowlist: "http://127.0.0.1:5001,http://169.254.169.254:80",
      lookupImpl: vi.fn()
    });

    const ok = await policy.resolveAndValidateDestination("http://127.0.0.1:5001/health");
    expect(ok.isDevAllowed).toBe(true);
    expect(ok.address).toBe("127.0.0.1");

    // Different port or scheme is rejected.
    await expect(
      policy.resolveAndValidateDestination("http://127.0.0.1:5002/health")
    ).rejects.toBeInstanceOf(DestinationBlockedError);
    await expect(
      policy.resolveAndValidateDestination("https://127.0.0.1:5001/health")
    ).rejects.toBeInstanceOf(DestinationBlockedError);

    // Metadata IP stays blocked even if placed in devAllowlist.
    await expect(
      policy.resolveAndValidateDestination("http://169.254.169.254/latest/meta-data/")
    ).rejects.toBeInstanceOf(DestinationBlockedError);
  });
});
