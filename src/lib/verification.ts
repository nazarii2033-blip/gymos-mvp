import { createHash } from "node:crypto";

export const VERIFICATION_BUCKET = "verification-evidence";
const MAX_BUCKET_BYTES = 10 * 1024 * 1024;
const configuredLimit = Number(process.env.VERIFICATION_MAX_EVIDENCE_BYTES);
export const MAX_EVIDENCE_BYTES = Number.isSafeInteger(configuredLimit)
  && configuredLimit > 0 && configuredLimit <= MAX_BUCKET_BYTES
  ? configuredLimit
  : MAX_BUCKET_BYTES;

const MIME_EXTENSIONS: Record<string, string[]> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "application/pdf": [".pdf"],
};

export type ValidatedEvidence = {
  bytes: Uint8Array;
  mimeType: keyof typeof MIME_EXTENSIONS;
  sha256: string;
  fileName: string;
  sizeBytes: number;
  checks: { signature_valid: true; video_duration_checked: false };
};

export function validateEvidenceFile(
  file: File,
  bytes: Uint8Array,
  maxBytes = MAX_EVIDENCE_BYTES,
): ValidatedEvidence {
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    throw new Error(`Файл має бути розміром від 1 байта до ${Math.floor(maxBytes / 1024 / 1024)} МБ.`);
  }

  const mimeType = file.type as keyof typeof MIME_EXTENSIONS;
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
  if (!MIME_EXTENSIONS[mimeType]?.includes(extension)) {
    throw new Error("Дозволені лише JPEG, PNG, WebP та PDF.");
  }

  const isJpeg = mimeType === "image/jpeg"
    && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = mimeType === "image/png"
    && bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isWebp = mimeType === "image/webp"
    && bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  const isPdf = mimeType === "application/pdf"
    && bytes.length >= 5
    && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  if (!isJpeg && !isPng && !isWebp && !isPdf) {
    throw new Error("Формат або вміст файлу не пройшов базову перевірку.");
  }

  const safeFileName = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 255) || "evidence";
  return {
    bytes,
    mimeType,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    fileName: safeFileName,
    sizeBytes: bytes.byteLength,
    checks: { signature_valid: true, video_duration_checked: false },
  };
}
