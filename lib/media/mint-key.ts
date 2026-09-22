// Mint a unique MinIO object key. Shared by the upload route and the
// group-report image provider — keep the format stable: /api/media/file
// only proxies keys under media/, and existing keys must stay addressable.

import { randomBytes } from "node:crypto";

export function mintMediaKey(ext: string = "bin"): string {
  return `media/${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.${ext}`;
}
