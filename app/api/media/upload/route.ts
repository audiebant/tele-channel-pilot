// Receives a single image upload, stores it in MinIO, returns the object key.
// M1 supports images only (albums/video arrive in M2).

import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getStorage } from "@/lib/media/storage-adapter";

const MAX_BYTES = 20 * 1024 * 1024; // 20MB

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "未提供文件" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "文件过大（上限 20MB）" }, { status: 413 });
  }
  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ error: "仅支持图片" }, { status: 415 });
  }

  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "bin").toLowerCase();
  const key = `media/${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.${ext}`;
  const buf = Buffer.from(await file.arrayBuffer());

  try {
    await getStorage().put(key, buf, file.type);
  } catch (e) {
    return NextResponse.json(
      { error: "存储失败", detail: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }

  return NextResponse.json({
    key,
    type: "image",
    size: file.size,
    name: file.name,
    contentType: file.type,
  });
}
