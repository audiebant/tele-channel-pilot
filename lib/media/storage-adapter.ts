// Unified media storage seam. Only the MinIO (S3-compatible) driver is
// implemented; the `local` driver is intentionally NOT built (no speculative
// code). Callers go through getStorage() so a future driver can be swapped in
// without touching routes.

import { minioStorage } from "./minio";

export interface StoredObject {
  // Plain ArrayBuffer-backed so it satisfies Bufferless APIs (Blob, Response).
  body: Uint8Array<ArrayBuffer>;
  contentType?: string;
}

export interface MediaStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject>;
  delete(key: string): Promise<void>;
}

export function getStorage(): MediaStorage {
  const driver = process.env.MEDIA_STORAGE_DRIVER ?? "s3";
  if (driver !== "s3") {
    throw new Error(
      `unsupported MEDIA_STORAGE_DRIVER="${driver}" (only "s3" / MinIO is implemented)`,
    );
  }
  return minioStorage;
}
