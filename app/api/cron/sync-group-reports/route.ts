// Cron: settle SUBMITTED group reports — look each report's Post back up by
// publishPostId and write its terminal result (PUBLISHED/FAILED) back into the
// report state machine. Self-authenticated via x-cron-secret exactly like
// publish-due-posts (the /api/cron prefix is session-exempt in proxy.ts).

import { NextResponse, type NextRequest } from "next/server";
import { syncSubmittedReports } from "@/lib/group-report/write-back";

export async function POST(req: NextRequest) {
  if (req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  try {
    const summary = await syncSubmittedReports();
    return NextResponse.json(summary);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "write-back failed" },
      { status: 500 },
    );
  }
}
