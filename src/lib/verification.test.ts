import { describe, expect, it } from "vitest";
import { validateEvidenceFile } from "./verification";

function file(name: string, type: string, bytes: number[]) {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("verification evidence validation", () => {
  it("accepts JPEG and calculates a stable cryptographic hash", () => {
    const data = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
    const first = validateEvidenceFile(file("proof.jpg", "image/jpeg", [...data]), data);
    const second = validateEvidenceFile(file("proof.jpg", "image/jpeg", [...data]), data);
    expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(first.sha256).toBe(second.sha256);
    expect(first.checks.signature_valid).toBe(true);
  });

  it("rejects mismatched and unsupported formats", () => {
    expect(() => validateEvidenceFile(file("proof.jpg", "image/jpeg", [0x00, 0x01]), new Uint8Array([0, 1])))
      .toThrow(/базову перевірку/i);
    expect(() => validateEvidenceFile(file("proof.mp4", "video/mp4", [0, 0, 0, 0]), new Uint8Array([0, 0, 0, 0])))
      .toThrow(/дозволені лише/i);
  });

  it("rejects empty and oversized files", () => {
    expect(() => validateEvidenceFile(file("empty.png", "image/png", []), new Uint8Array()))
      .toThrow(/розміром/i);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() => validateEvidenceFile(file("large.png", "image/png", [...png]), png, 4))
      .toThrow(/розміром/i);
  });
});
