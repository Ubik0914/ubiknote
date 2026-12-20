import { describe, expect, it } from "vitest";

import { assetLinks, normalizeFingerprint, parseFingerprints } from "@/lib/android/assetlinks";

const A = "A".repeat(64);
const B = "B".repeat(64);
const colonised = (hex: string) => (hex.match(/.{2}/g) ?? []).join(":");

describe("normalizeFingerprint", () => {
  it("accepts the form keytool prints and returns it unchanged", () => {
    expect(normalizeFingerprint(colonised(A))).toBe(colonised(A));
  });

  it("accepts the colon-less and lowercase spellings tools also produce", () => {
    expect(normalizeFingerprint(A.toLowerCase())).toBe(colonised(A));
    expect(normalizeFingerprint(` ${colonised(A).toLowerCase()} `)).toBe(colonised(A));
  });

  it.each([
    ["too short", "AB:CD"],
    ["not hex", "Z".repeat(64)],
    ["a SHA-1 fingerprint", colonised("A".repeat(40))],
    ["empty", ""],
  ])("rejects %s", (_label, input) => {
    expect(normalizeFingerprint(input)).toBeNull();
  });
});

describe("parseFingerprints", () => {
  it("keeps both keys, which Play App Signing makes the normal case", () => {
    // The upload key you hold and the app-signing key Google holds are
    // different certificates. List one and the app is verified only for
    // whichever of the two installed it.
    expect(parseFingerprints(`${colonised(A)}, ${colonised(B)}`)).toEqual([
      colonised(A),
      colonised(B),
    ]);
  });

  it("splits on whitespace as well as commas", () => {
    expect(parseFingerprints(`${colonised(A)}\n${colonised(B)}`)).toHaveLength(2);
  });

  it("de-duplicates across spellings of the same certificate", () => {
    expect(parseFingerprints(`${colonised(A)},${A.toLowerCase()}`)).toEqual([colonised(A)]);
  });

  it("drops a malformed entry instead of passing it through", () => {
    // Chrome rejects a statement with a bad fingerprint wholesale, so letting
    // one through would take the valid one beside it down too.
    expect(parseFingerprints(`nonsense, ${colonised(A)}`)).toEqual([colonised(A)]);
  });

  it("is empty for an unset variable", () => {
    expect(parseFingerprints(undefined)).toEqual([]);
    expect(parseFingerprints("")).toEqual([]);
  });
});

describe("assetLinks", () => {
  it("vouches for the app with the one relation a TWA needs", () => {
    const links = assetLinks({
      packageName: "app.websidian.twa",
      fingerprints: colonised(A),
    });
    expect(links).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "app.websidian.twa",
          sha256_cert_fingerprints: [colonised(A)],
        },
      },
    ]);
  });

  it("says nothing at all when either half is missing", () => {
    // Serving a statement with no usable fingerprint would claim the app is
    // associated while failing verification — worse to debug than a 404.
    expect(assetLinks({ packageName: "app.websidian.twa", fingerprints: undefined })).toBeNull();
    expect(assetLinks({ packageName: undefined, fingerprints: colonised(A) })).toBeNull();
    expect(assetLinks({ packageName: "app.websidian.twa", fingerprints: "oops" })).toBeNull();
  });

  it.each([
    ["a single segment", "axisnote"],
    ["a leading digit in a segment", "app.1axisnote"],
    ["a hyphen, which Java identifiers do not allow", "app.web-sidian"],
    ["a trailing dot", "app.websidian."],
  ])("refuses %s as a package name", (_label, packageName) => {
    expect(assetLinks({ packageName, fingerprints: colonised(A) })).toBeNull();
  });
});
