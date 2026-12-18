// Business timezone. The server's local timezone takes no part in any business
// decision or display: prod containers run UTC, the operator does not.

const formatters = new Map<string, Intl.DateTimeFormat>();

/** IANA zone name from APP_TZ; Asia/Shanghai when unset. */
export function appTz(): string {
  return process.env.APP_TZ || "Asia/Shanghai";
}

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    // An invalid zone throws here — a bad APP_TZ must not pass silently.
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Wall-clock fields of `date` as read on a clock in `tz`. */
export function zonedParts(date: Date, tz = appTz()): ZonedParts {
  const p: Record<string, number> = {};
  for (const part of formatter(tz).formatToParts(date)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second };
}

/** Offset of `tz` from UTC at the instant `date`, in ms (east positive). */
export function tzOffsetMs(date: Date, tz = appTz()): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const floored = Math.floor(date.getTime() / 1000) * 1000; // parts carry no milliseconds
  return asUtc - floored;
}

/** The instant at which a clock in `tz` reads `year-month-day hour:minute`. */
export function zonedWallToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  tz = appTz(),
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const guess = wall - tzOffsetMs(new Date(wall), tz);
  // A DST change between the guess and the answer moves the offset — one correction settles it.
  return new Date(wall - tzOffsetMs(new Date(guess), tz));
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** `YYYY-MM-DD HH:mm` on a clock in `tz` — for everything the server renders. */
export function formatInAppZ(date: Date, tz = appTz()): string {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

// ---- browser side: <input type="datetime-local"> holds wall time in the BROWSER's zone ----

/** ISO instant → the value a `datetime-local` input shows for that same instant. */
export function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
