// Phase-5 auto driver: daily unattended reports. Runs inside the per-minute
// cron endpoint (no queue — locked decision). For each enabled auto source
// whose generateAt time-of-day has arrived (catch-up semantics: a missed tick
// still fires later in the day), claim the day's period by INSERTING the
// report row — the @@unique([sourceConfigId, periodStart]) IS the claim (Phase
// 6's duplicate guard). Then drive the very same pipeline steps the manual UI
// uses, authoring the Post as the system User. SUBMITTED reports settle via
// the Phase-2 write-back cron, which is headless by construction.

import { prisma } from "@/lib/prisma";
import { appTz, zonedParts, zonedWallToUtc } from "@/lib/time";
import { analyzeStep, imageStep, submitStep } from "./pipeline";
import { excludeReason } from "./corpus-cleaning";
import { getMessageSource } from "./sources";

/** Below this many messages in the period, a day simply isn't reportable. */
export const MIN_MESSAGES = 5;

/**
 * Pure: the reporting period = yesterday 00:00 → today 00:00 on the business
 * clock (APP_TZ) — never the server's, which in production is UTC: a day that
 * flips at 08:00 Beijing time would cut every report in half.
 */
export function dailyPeriod(now: Date, tz: string = appTz()): { start: Date; end: Date } {
  const today = zonedParts(now, tz);
  const end = zonedWallToUtc(today.year, today.month, today.day, 0, 0, tz);
  const start = zonedWallToUtc(today.year, today.month, today.day - 1, 0, 0, tz);
  return { start, end };
}

/** Pure: due once the business clock's time-of-day has reached generateAt ("HH:MM"). */
export function isDueAt(generateAt: string | null | undefined, now: Date, tz: string = appTz()): boolean {
  const m = generateAt?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return false;
  const at = zonedParts(now, tz);
  return at.hour * 60 + at.minute >= h * 60 + min;
}

export interface AutoSummary {
  due: number;
  generated: number;
  failed: number;
  skipped: number; // already done / not due counted separately; this is too-few-messages
}

export async function runAutoReports(now: Date = new Date()): Promise<AutoSummary> {
  const summary: AutoSummary = { due: 0, generated: 0, failed: 0, skipped: 0 };

  // System author, locked per design.md §3.1 (seeded by migration, telegramId 0).
  const systemUser = await prisma.user.findUnique({ where: { telegramId: 0n } });
  if (!systemUser) return summary;

  const cfgs = await prisma.sourceConfig.findMany({
    where: { enabled: true, autoEnabled: true, source: "telegram-bot" },
    orderBy: { id: "asc" },
  });
  const { start, end } = dailyPeriod(now);

  for (const cfg of cfgs) {
    if (!isDueAt(cfg.generateAt, now)) continue;
    summary.due += 1;

    try {
      // Claim: unique(sourceConfigId, periodStart) — P2002 means already done.
      const messages = await getMessageSource("telegram-bot").fetch({
        kind: "telegram-bot",
        sourceConfigId: cfg.id,
        ...(cfg.chatId ? { chatId: cfg.chatId } : {}),
        since: start,
        until: end,
      });
      // Counted after cleaning: a day of links and emoji is not a reportable day.
      if (messages.filter((m) => excludeReason(m) === null).length < MIN_MESSAGES) {
        summary.skipped += 1;
        continue;
      }

      const report = await prisma.groupReport
        .create({
          data: {
            source: "telegram-bot",
            sourceConfigId: cfg.id,
            periodStart: start,
            periodEnd: end,
            sourceMessageIds: messages.map((m) => m.dbId!),
          },
        })
        .catch((e: { code?: string }) => (e.code === "P2002" ? null : Promise.reject(e)));

      if (!report) continue; // already generated for this period
      const id = report.id;

      const analyze = await analyzeStep(id);
      if (!analyze.ok) {
        summary.failed += 1;
        continue;
      }
      const image = await imageStep(id);
      if (!image.ok) {
        summary.failed += 1;
        continue;
      }

      if (!cfg.publishChannelId) {
        await prisma.groupReport.update({
          where: { id },
          data: {
            status: "FAILED",
            errorCode: "POST_NO_CHANNEL",
            errorMessage: "来源未配置自动发布频道，请在采集来源设置中选择",
          },
        });
        summary.failed += 1;
        continue;
      }
      const submit = await submitStep(id, {
        channelId: cfg.publishChannelId,
        authorId: systemUser.id,
      });
      if (!submit.ok) {
        // Driver-side failure bookkeeping: nobody will click retry here — mark
        // the step so the report is visible and re-submittable from the UI.
        await prisma.groupReport
          .update({
            where: { id },
            data: {
              status: "FAILED",
              errorCode: `POST_${submit.code}`,
              errorMessage: submit.message,
            },
          })
          .catch(() => {});
        summary.failed += 1;
        continue;
      }
      summary.generated += 1; // SUBMITTED — write-back settles it headlessly
    } catch (e) {
      summary.failed += 1;
      await prisma.sourceConfig
        .update({
          where: { id: cfg.id },
          data: { lastError: e instanceof Error ? e.message : String(e) },
        })
        .catch(() => {});
    }
  }
  return summary;
}
