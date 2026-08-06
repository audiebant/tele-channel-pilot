"use client";

import { useEffect, useRef } from "react";

/**
 * Telegram Login Widget. The <script> MUST be created imperatively:
 * React 19 hoists a JSX-rendered <script async src> into <head>, and the
 * widget then injects its iframe button next to the tag — inside <head>,
 * invisible. Appending it into this div keeps the iframe in place.
 */
export function TelegramLoginWidget({
  botUsername,
  authUrl,
  lang,
}: {
  botUsername: string;
  authUrl: string;
  lang: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-auth-url", authUrl);
    script.setAttribute("data-request-access", "write");
    script.setAttribute("data-lang", lang);
    container.appendChild(script);

    return () => {
      // Removes the injected iframe as well (widget replaces the script tag).
      container.innerHTML = "";
    };
  }, [botUsername, authUrl, lang]);

  return <div ref={containerRef} />;
}
