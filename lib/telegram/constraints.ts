// Telegram content limits. Plain text is measured against these *after*
// stripping formatting (entities/tags do not count toward the limit).

export const TEXT_MAX = 4096; // sendMessage
export const CAPTION_MAX = 1024; // sendPhoto / sendMediaGroup (first item only)
export const MEDIA_MAX = 10; // sendMediaGroup upper bound

/** The applicable character limit depending on whether media is attached. */
export const limitFor = (hasMedia: boolean): number =>
  hasMedia ? CAPTION_MAX : TEXT_MAX;
