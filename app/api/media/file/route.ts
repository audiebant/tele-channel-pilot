// Proxies a stored media object back to the (authenticated) browser for preview.
// Keeps MinIO private; the browser never touches the storage endpoint directly.

import { type NextRequest, NextResponse } from "next/server";
import { getStorage } from "@/lib/media/storage-adapter";

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!key || !key.startsWith("media/")) {
    return NextResponse.json({ error: "bad key" }, { status: 400 });
  }
  try {
    const { body, contentType } = await getStorage().get(key);
    return new NextResponse(body, {
      headers: {
        "Content-Type": contentType ?? "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}
