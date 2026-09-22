// Manual trigger for the analysis step. Thin shell around pipeline.analyzeStep
// (shared with the Phase-5 auto driver) — auth + HTTP mapping only.

import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/guards";
import { analyzeStep } from "@/lib/group-report/pipeline";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const result = await analyzeStep(id);
  if (result.ok) return NextResponse.json({ ok: true, status: result.status });
  const status = result.code.startsWith("AI_") || result.code.startsWith("DRAFT_") ? 502 : 400;
  return NextResponse.json(
    { error: result.message, code: result.code },
    { status: result.code === "NOT_FOUND" ? 404 : status },
  );
}
