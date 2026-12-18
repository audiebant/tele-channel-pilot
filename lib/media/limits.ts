// What Telegram takes as a photo or a video — asked once, by the upload route
// (authoritative) and by the editor (so a bad file is named before its bytes travel).

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** Why Telegram cannot take this file, or null when it can. */
export function uploadProblem(file: { type: string; size: number }): string | null {
  if ((IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return file.size > IMAGE_MAX_BYTES ? `图片超过 ${IMAGE_MAX_BYTES / 1024 / 1024}MB 上限` : null;
  }
  if (file.type.startsWith("video/")) {
    return file.size > VIDEO_MAX_BYTES ? `视频超过 ${VIDEO_MAX_BYTES / 1024 / 1024}MB 上限` : null;
  }
  // A GIF, an SVG, an HEIC…: Telegram would send it as a file or a animation, never as a photo in an album.
  if (file.type.startsWith("image/")) {
    return "Telegram 不支持该图片格式（仅 JPEG / PNG / WebP）";
  }
  return "仅支持图片或视频";
}
