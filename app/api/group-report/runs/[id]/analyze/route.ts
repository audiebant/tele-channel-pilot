// Run the analysis step: IMPORTED/FAILED → ANALYZING → DRAFT_READY (or FAILED).
// The AI call runs inline; the ANALYZING flip is persisted first so a crash
// leaves a re-enterable state (>5min staleness, run-state-machine).

import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { buildGroupReportContext } from "@/lib/group-report/context-builder";
import { runAnalysis } from "@/lib/group-report/analysis-provider";
import { canAnalyze } from "@/lib/group-report/run-state-machine";
import type { NormalizedGroupMessage } from "@/lib/group-report/types";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const report = await prisma.groupReport.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "not found" }, { status: 404 });

  const guard = canAnalyze(report);
  if (!guard.ok) return NextResponse.json({ error: guard.message }, { status: 400 });

  const ids = (report.sourceMessageIds as string[]).map(BigInt);
  const rows = await prisma.groupMessage.findMany({ where: { id: { in: ids } } });
  if (rows.length === 0) {
    return NextResponse.json({ error: "该群报没有关联的群消息" }, { status: 400 });
  }
  const messages: NormalizedGroupMessage[] = rows.map((r) => ({
    sender: r.sender,
    sentAt: r.sentAt,
    text: r.text,
  }));

  await prisma.groupReport.update({
    where: { id },
    data: { status: "ANALYZING", errorCode: null, errorMessage: null },
  });

  const result = await runAnalysis(buildGroupReportContext(report.source, messages), ids.map(String));
  if (!result.ok) {
    await prisma.groupReport.update({
      where: { id },
      data: { status: "FAILED", errorCode: result.code, errorMessage: result.message },
    });
    return NextResponse.json({ error: result.message, code: result.code }, { status: 502 });
  }

  await prisma.groupReport.update({
    where: { id },
    data: {
      status: "DRAFT_READY",
      draftJson: {
        draft: result.draft,
        captionDoc: result.captionDoc,
        promptVersion: result.promptVersion,
      } as unknown as Prisma.InputJsonValue,
      promptVersion: result.promptVersion,
      errorCode: null,
      errorMessage: null,
    },
  });

  return NextResponse.json({ ok: true, status: "DRAFT_READY" });
}
