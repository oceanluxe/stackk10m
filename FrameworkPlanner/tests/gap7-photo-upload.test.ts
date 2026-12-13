import { describe, it, expect } from "vitest";
import {
  validatePropertyPhotoFile, validateMediaFile, detectMimeFromMagic,
} from "../server/media/mime-guard.js";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
function ftyp(brand: string): Buffer {
  const b = Buffer.alloc(24);
  b.writeUInt32BE(24, 0); b.write("ftyp", 4, "latin1"); b.write(brand, 8, "latin1");
  return b;
}

describe("Gap 7 opportunity photo validation", () => {
  it("accepts JPEG/PNG with matching magic bytes", () => {
    expect(validatePropertyPhotoFile({ fileName: "a.jpg", declaredMime: "image/jpeg", buffer: jpeg }).ok).toBe(true);
    expect(validatePropertyPhotoFile({ fileName: "a.png", declaredMime: "image/png", buffer: png }).ok).toBe(true);
  });
  it("accepts iPhone HEIC/HEIF and AVIF (previously rejected by multer allowlist)", () => {
    expect(detectMimeFromMagic(ftyp("heic"))).toBe("image/heic");
    expect(detectMimeFromMagic(ftyp("mif1"))).toBe("image/heif");
    expect(detectMimeFromMagic(ftyp("avif"))).toBe("image/avif");
    expect(validatePropertyPhotoFile({ fileName: "IMG_1.heic", declaredMime: "image/heic", buffer: ftyp("heic") }).ok).toBe(true);
    // HEIC container with mif1 brand declared as heic is the same family.
    expect(validatePropertyPhotoFile({ fileName: "IMG_2.heic", declaredMime: "image/heic", buffer: ftyp("mif1") }).ok).toBe(true);
    expect(validatePropertyPhotoFile({ fileName: "a.avif", declaredMime: "image/avif", buffer: ftyp("avif") }).ok).toBe(true);
  });
  it("rejects empty, spoofed, and non-image content regardless of declared type", () => {
    expect(validatePropertyPhotoFile({ fileName: "a.jpg", declaredMime: "image/jpeg", buffer: Buffer.alloc(0) }).ok).toBe(false);
    const spoof = validatePropertyPhotoFile({ fileName: "a.jpg", declaredMime: "image/jpeg", buffer: Buffer.from("<script>alert(1)</script>") });
    expect(spoof.ok).toBe(false);
    const mismatch = validatePropertyPhotoFile({ fileName: "a.png", declaredMime: "image/png", buffer: jpeg });
    expect(mismatch.ok).toBe(false);
    const pdf = validatePropertyPhotoFile({ fileName: "a.jpg", declaredMime: "image/jpeg", buffer: Buffer.from("%PDF-1.7 hello") });
    expect(pdf.ok).toBe(false);
    const svg = validatePropertyPhotoFile({ fileName: "a.svg", declaredMime: "image/svg+xml", buffer: Buffer.from("<svg onload=alert(1)/>") });
    expect(svg.ok).toBe(false);
  });
  it("MMS/media validation unchanged: HEIC still not a generic media type", () => {
    expect(validateMediaFile({ fileName: "a.heic", declaredMime: "image/heic", buffer: ftyp("heic") }).ok).toBe(false);
    expect(validateMediaFile({ fileName: "a.jpg", declaredMime: "image/jpeg", buffer: jpeg }).ok).toBe(true);
  });
});
