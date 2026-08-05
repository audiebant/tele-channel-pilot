// Receives a media upload, stores it in MinIO, returns the object key + type.
// Supports images and videos (albums/mixed groups arrive in M2).

import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { getStorage } from "@/lib/media/storage-adapter";

const MAX_BYTES = 50 * 1024 * 1024; // 50MB

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "未提供文件" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "文件过大（上限 50MB）" }, { status: 413 });
  }
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (!isImage && !isVideo) {
    return NextResponse.json({ error: "仅支持图片或视频" }, { status: 415 });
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
    type: isVideo ? "video" : "image",
    size: file.size,
    name: file.name,
    contentType: file.type,
  });
}
