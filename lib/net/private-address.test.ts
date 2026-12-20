import { describe, expect, it } from "vitest";

import { isPublicAddress } from "@/lib/net/private-address";

describe("isPublicAddress", () => {
  it("allows ordinary public addresses", () => {
    for (const ip of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700::1111"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
  });

  it("refuses loopback", () => {
    for (const ip of ["127.0.0.1", "127.1.2.3", "::1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });

  it("refuses the cloud metadata address", () => {
    // The single most valuable SSRF target on a deployed host.
    expect(isPublicAddress("169.254.169.254")).toBe(false);
  });

  it("refuses private ranges", () => {
    for (const ip of [
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "100.64.0.1",
      "fd00::1",
      "fe80::1",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });

  it("allows addresses just outside the private ranges", () => {
    // Guards the mask arithmetic against being one bit too greedy.
    for (const ip of ["172.15.255.255", "172.32.0.0", "11.0.0.1", "9.255.255.255"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
  });

  it("judges IPv4-mapped IPv6 on the address it actually reaches", () => {
    // ::ffff:127.0.0.1 is loopback wearing an IPv6 costume.
    expect(isPublicAddress("::ffff:127.0.0.1")).toBe(false);
    expect(isPublicAddress("::ffff:169.254.169.254")).toBe(false);
    expect(isPublicAddress("::ffff:8.8.8.8")).toBe(true);
  });

  it("refuses unspecified, multicast and reserved space", () => {
    for (const ip of ["0.0.0.0", "::", "224.0.0.1", "255.255.255.255", "240.0.0.1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });

  it("refuses anything it cannot parse", () => {
    // An address we can't classify is not one to connect to.
    for (const ip of ["", "  ", "not-an-ip", "1.2.3", "1.2.3.4.5", "999.1.1.1"]) {
      expect(isPublicAddress(ip), JSON.stringify(ip)).toBe(false);
    }
  });

  it("ignores a zone index on link-local", () => {
    expect(isPublicAddress("fe80::1%eth0")).toBe(false);
  });
});
