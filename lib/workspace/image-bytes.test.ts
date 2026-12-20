import { describe, expect, it } from "vitest";

import {
  extensionOf,
  hasUploadImageExtension,
  imageNameFromUrl,
  sameImageType,
  sniffImageExtension,
} from "@/lib/workspace/image-bytes";

/** A header, padded out so the length checks see a plausible file. */
const header = (...bytes: number[]) => {
  const out = new Uint8Array(32);
  out.set(bytes, 0);
  return out;
};
const ascii = (text: string, at = 0) => {
  const out = new Uint8Array(32);
  for (let i = 0; i < text.length; i += 1) out[at + i] = text.charCodeAt(i);
  return out;
};

describe("sniffImageExtension", () => {
  it("knows each format this app writes", () => {
    expect(sniffImageExtension(header(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(
      ".png",
    );
    expect(sniffImageExtension(header(0xff, 0xd8, 0xff, 0xe0))).toBe(".jpg");
    expect(sniffImageExtension(ascii("GIF89a"))).toBe(".gif");
    expect(sniffImageExtension(header(0x42, 0x4d, 0x36))).toBe(".bmp");
  });

  it("reads WebP and AVIF from the box they sit in, not the first bytes", () => {
    const webp = ascii("RIFF");
    webp.set(ascii("WEBP").subarray(0, 4), 8);
    expect(sniffImageExtension(webp)).toBe(".webp");

    const avif = ascii("ftyp", 4);
    avif.set(ascii("avif").subarray(0, 4), 8);
    expect(sniffImageExtension(avif)).toBe(".avif");
  });

  it("refuses SVG, HTML and anything else", () => {
    // The whole point of sniffing: an SVG named .png is still an SVG.
    expect(sniffImageExtension(ascii("<svg xmlns='http://www.w3.org/2000/svg'>"))).toBeNull();
    expect(sniffImageExtension(ascii("<!doctype html>"))).toBeNull();
    expect(sniffImageExtension(ascii("just text"))).toBeNull();
    expect(sniffImageExtension(new Uint8Array(0))).toBeNull();
  });

  it("does not read past the end of a short buffer", () => {
    expect(sniffImageExtension(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(sniffImageExtension(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe("extensions", () => {
  it("treats .jpg and .jpeg as one format", () => {
    expect(sameImageType(".jpeg", ".jpg")).toBe(true);
    expect(sameImageType(".JPG", ".jpg")).toBe(true);
    expect(sameImageType(".png", ".jpg")).toBe(false);
  });

  it("reads an extension off a name, and nothing off a name without one", () => {
    expect(extensionOf("a/b/cover.PNG")).toBe(".png");
    expect(extensionOf("cover")).toBe("");
    expect(extensionOf(".gitignore")).toBe("");
  });

  it("accepts only the raster extensions", () => {
    expect(hasUploadImageExtension("x.png")).toBe(true);
    expect(hasUploadImageExtension("x.AVIF")).toBe(true);
    expect(hasUploadImageExtension("x.svg")).toBe(false);
    expect(hasUploadImageExtension("x.md")).toBe(false);
  });
});

describe("imageNameFromUrl", () => {
  it("keeps the address's own name and gives it the proved extension", () => {
    expect(imageNameFromUrl("https://example.com/img/cover.png", ".png")).toBe("cover.png");
    // The bytes said JPEG; the address's .png does not get to decide.
    expect(imageNameFromUrl("https://example.com/img/cover.png", ".jpg")).toBe("cover.jpg");
    expect(imageNameFromUrl("https://example.com/a/b/diagram", ".webp")).toBe("diagram.webp");
  });

  it("decodes the segment and sanitises what comes out", () => {
    expect(imageNameFromUrl("https://example.com/%E7%8C%AB.png", ".png")).toBe("猫.png");
    // `a%2Fb%3Ac.png` decodes to `a/b:c.png`: the directory part is dropped and
    // the colon becomes a space, so what is left is one safe segment.
    expect(imageNameFromUrl("https://example.com/a%2Fb%3Ac.png", ".png")).toBe("b c.png");
  });

  it("falls back to `image` when the address carries no usable name", () => {
    expect(imageNameFromUrl("https://example.com/", ".png")).toBe("image.png");
    expect(imageNameFromUrl("https://example.com/?id=7", ".gif")).toBe("image.gif");
    expect(imageNameFromUrl("not a url", ".png")).toBe("image.png");
  });

  it("drops a query string rather than putting it in the filename", () => {
    expect(imageNameFromUrl("https://example.com/cover.png?w=800", ".png")).toBe("cover.png");
  });
});
