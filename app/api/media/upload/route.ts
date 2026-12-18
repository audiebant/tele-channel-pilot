// Receives a media upload, stores it in MinIO, returns the object key + type.
// Images and videos only, by Telegram's own limits (lib/media/limits.ts).

import { NextResponse, type NextRequest } from "next/server";
import { getStorage } from "@/lib/media/storage-adapter";
import { mintMediaKey } from "@/lib/media/mint-key";
import { uploadProblem } from "@/lib/media/limits";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "未提供文件" }, { status: 400 });
  }
  // The editor asks the same before uploading; a direct call gets the same answer.
  const problem = uploadProblem(file);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }
  const isVideo = file.type.startsWith("video/");

  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "bin").toLowerCase();
  const key = mintMediaKey(ext);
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
