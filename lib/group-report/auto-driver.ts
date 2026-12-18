// Phase-5 auto driver: daily unattended reports. Runs inside the per-minute
// cron endpoint (no queue — locked decision). For each enabled auto source
// whose generateAt time-of-day has arrived (catch-up semantics: a missed tick
// still fires later in the day), claim the day's period by INSERTING the
// report row — the @@unique([sourceConfigId, periodStart]) IS the claim (Phase
// 6's duplicate guard). Then drive the very same pipeline steps the manual UI
// uses, authoring the Post as the system User. SUBMITTED reports settle via
// the Phase-2 write-back cron, which is headless by construction.
//
// Two operator decisions per source: autoPublish (off = the run stops at
// IMAGE_READY for a human to click ③) and the one automatic retry a transient
// AI failure gets (network / timeout / 5xx — config, structure and validation
// failures repeat by nature and are not retried).

import type { SourceConfig } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appTz, zonedParts, zonedWallToUtc } from "@/lib/time";
import { analyzeStep, imageStep, submitStep, type StepResult } from "./pipeline";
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
  generated: number; // SUBMITTED — autoPublish on
  awaiting: number; // IMAGE_READY, waiting for a human — autoPublish off
  failed: number;
  skipped: number; // already done / not due counted separately; this is too-few-messages
  retried: number; // steps that got the one automatic retry
}

/**
 * One pipeline step for the auto flow. A transient failure gets ONE immediate
 * retry of the same step; the second attempt is what counts. Whatever the
 * retry did is pushed to `notes`, which lands on the report (recordNotes).
 */
export async function withAutoRetry(
  id: bigint,
  step: (id: bigint) => Promise<StepResult>,
  what: "分析" | "生图",
  notes: string[],
): Promise<StepResult> {
  const first = await step(id);
  if (first.ok || !first.transient) return first;
  const second = await step(id);
  notes.push(
    second.ok
      ? `首次${what}因临时错误失败（${first.message}），已自动重试一次成功`
      : `已自动重试一次仍失败。首次：${first.message}`,
  );
  return second;
}

/**
 * The run's retry notes stay on the report. In front of an error the operator
 * must act on; on their own when the run got through (no errorCode — the page
 * shows that grey, not red).
 */
async function recordNotes(id: bigint, notes: string[]): Promise<void> {
  if (notes.length === 0) return;
  const row = await prisma.groupReport.findUnique({
    where: { id },
    select: { errorCode: true, errorMessage: true },
  });
  const text = notes.join("；");
  await prisma.groupReport.update({
    where: { id },
    data: {
      errorMessage: row?.errorCode && row.errorMessage ? `${text}；当前失败：${row.errorMessage}` : text,
    },
  });
}

async function runOne(
  cfg: SourceConfig,
  authorId: bigint,
  period: { start: Date; end: Date },
  summary: AutoSummary,
): Promise<void> {
  const messages = await getMessageSource("telegram-bot").fetch({
    kind: "telegram-bot",
    sourceConfigId: cfg.id,
    ...(cfg.chatId ? { chatId: cfg.chatId } : {}),
    since: period.start,
    until: period.end,
  });
  // Counted after cleaning: a day of links and emoji is not a reportable day.
  if (messages.filter((m) => excludeReason(m) === null).length < MIN_MESSAGES) {
    summary.skipped += 1;
    return;
  }

  // Claim: unique(sourceConfigId, periodStart) — P2002 means already done.
  const report = await prisma.groupReport
    .create({
      data: {
        source: "telegram-bot",
        sourceConfigId: cfg.id,
        periodStart: period.start,
        periodEnd: period.end,
        sourceMessageIds: messages.map((m) => m.dbId!),
      },
    })
    .catch((e: { code?: string }) => (e.code === "P2002" ? null : Promise.reject(e)));
  if (!report) return; // already generated for this period
  const id = report.id;

  const notes: string[] = [];
  try {
    const analyze = await withAutoRetry(id, analyzeStep, "分析", notes);
    if (!analyze.ok) {
      summary.failed += 1;
      return;
    }
    const image = await withAutoRetry(id, imageStep, "生图", notes);
    if (!image.ok) {
      summary.failed += 1;
      return;
    }

    // IMAGE_READY. autoPublish off: the operator confirms and clicks ③ here.
    if (!cfg.autoPublish) {
      summary.awaiting += 1;
      return;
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
      return;
    }
    const submit = await submitStep(id, { channelId: cfg.publishChannelId, authorId });
    if (!submit.ok) {
      // Driver-side failure bookkeeping: nobody will click retry here — mark
      // the step so the report is visible and re-submittable from the UI.
      await prisma.groupReport.update({
        where: { id },
        data: { status: "FAILED", errorCode: `POST_${submit.code}`, errorMessage: submit.message },
      });
      summary.failed += 1;
      return;
    }
    summary.generated += 1; // SUBMITTED — write-back settles it headlessly
  } finally {
    summary.retried += notes.length;
    await recordNotes(id, notes).catch(() => {});
  }
}

export async function runAutoReports(now: Date = new Date()): Promise<AutoSummary> {
  const summary: AutoSummary = { due: 0, generated: 0, awaiting: 0, failed: 0, skipped: 0, retried: 0 };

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
      await runOne(cfg, systemUser.id, { start, end }, summary);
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
