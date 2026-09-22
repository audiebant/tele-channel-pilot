// Cron: drive unattended daily group reports (Phase 5). Self-authenticated
// via x-cron-secret like the other /api/cron endpoints; the per-minute tick
// is cheap — isDueAt gates the work, and the (sourceConfigId, periodStart)
// unique index is the once-per-day claim.

import { NextResponse, type NextRequest } from "next/server";
import { runAutoReports } from "@/lib/group-report/auto-driver";

export async function POST(req: NextRequest) {
  if (req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  try {
    const summary = await runAutoReports();
    return NextResponse.json(summary);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "auto driver failed" },
      { status: 500 },
    );
  }
}
