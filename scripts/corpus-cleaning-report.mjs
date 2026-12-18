// Offline calibration for the corpus-cleaning rules (lib/group-report/corpus-cleaning.ts):
// run them over a chat export and print COUNTS ONLY — never a message's text.
//
//   node scripts/corpus-cleaning-report.mjs <export.json | export.txt> [more files…]
//
// A .json is read as a Telegram Desktop export (result.messages[] → text); any other
// file is read as plain text where every non-empty line is one message. Read the counts
// against what the group actually posts, then tune the list (REPORT_NOISE_KEYWORDS).
// Nothing here touches the database or the network.

import { readFileSync } from "node:fs";
import { excludeReason, NOISE_KEYWORDS } from "../lib/group-report/corpus-cleaning.ts";

const textOf = (m) => {
  const t = m?.text;
  if (typeof t === "string") return t;
  if (Array.isArray(t)) return t.map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).join("");
  return "";
};

const texts = [];
for (const file of process.argv.slice(2)) {
  const raw = readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      console.error(`${file}: not JSON`);
      process.exit(1);
    }
    const messages = parsed?.messages ?? parsed?.result?.messages ?? [];
    for (const m of messages) {
      const t = textOf(m).trim();
      if (t) texts.push(t);
    }
  } else {
    for (const line of raw.split("\n")) {
      if (line.trim()) texts.push(line.trim());
    }
  }
}

const counts = { kept: 0, link_only: 0, ad: 0, meaningless: 0 };
const perKeyword = new Map(NOISE_KEYWORDS.map((k) => [k, 0]));
for (const text of texts) {
  const reason = excludeReason({ text });
  counts[reason ?? "kept"] += 1;
  if (reason === "ad") for (const k of NOISE_KEYWORDS) if (text.includes(k)) perKeyword.set(k, perKeyword.get(k) + 1);
}
const pct = (n) => `${texts.length ? Math.round((n / texts.length) * 100) : 0}%`;
const excluded = counts.link_only + counts.ad + counts.meaningless;
console.log(`messages: ${texts.length}`);
console.log(`kept: ${counts.kept} (${pct(counts.kept)})   excluded: ${excluded} (${pct(excluded)})`);
console.log(`  link_only ${counts.link_only} · ad ${counts.ad} · meaningless ${counts.meaningless}`);
console.log(`ad hits per keyword: ${[...perKeyword].map(([k, n]) => `${k} ${n}`).join(" · ") || "(empty list)"}`);
console.log(`keywords in force: ${NOISE_KEYWORDS.length} (${process.env.REPORT_NOISE_KEYWORDS ? "REPORT_NOISE_KEYWORDS" : "default list"})`);
