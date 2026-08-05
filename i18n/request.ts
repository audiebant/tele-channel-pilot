// Non-routing i18n: locale resolved per request from the `locale` cookie, then
// Accept-Language, then default zh. No /[locale] path segment — existing routes
// stay where they are.
//
// Messages are imported STATICALLY (not via dynamic import) so Next's
// `output: "standalone"` bundler traces them into the server bundle.

import { getRequestConfig } from "next-intl/server";
import { headers } from "next/headers";
import zh from "../messages/zh.json";
import en from "../messages/en.json";
import ru from "../messages/ru.json";

const SUPPORTED = ["zh", "en", "ru"] as const;
const DEFAULT = "zh";
type Locale = (typeof SUPPORTED)[number];

const MESSAGES = { zh, en, ru };

function isSupported(v: string): v is Locale {
  return (SUPPORTED as readonly string[]).includes(v);
}

export default getRequestConfig(async () => {
  const h = await headers();
  const cookieRaw = h.get("cookie") ?? "";
  const cookieLocale = cookieRaw
    .match(/(?:^|;\s*)locale=([^;]+)/)?.[1]
    .trim();

  let locale: Locale = DEFAULT;
  if (cookieLocale && isSupported(cookieLocale)) {
    locale = cookieLocale;
  } else {
    const al = h.get("accept-language");
    if (al) {
      for (const part of al.split(",")) {
        const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
        if (isSupported(code)) {
          locale = code;
          break;
        }
      }
    }
  }

  return { locale, messages: MESSAGES[locale] };
});

export { SUPPORTED, DEFAULT };
