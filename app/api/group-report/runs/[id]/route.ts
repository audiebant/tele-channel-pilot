// Manual caption edit (PATCH). Thin shell around caption-edit.editCaption —
// auth + HTTP mapping only, like the step routes next to it.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { editCaption } from "@/lib/group-report/caption-edit";
import type { TiptapDoc, TiptapNode } from "@/lib/telegram/html-serializer";

// The body is only shape-checked here. What a caption may CONTAIN is decided
// by validateCaptionDoc (draft-constraints) — one rulebook for build and edit.
const Node: z.ZodType<TiptapNode> = z.lazy(() =>
  z.object({
    type: z.string().min(1),
    text: z.string().optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    marks: z
      .array(z.object({ type: z.string().min(1), attrs: z.record(z.string(), z.unknown()).optional() }))
      .optional(),
    content: z.array(Node).optional(),
  }),
);
const Body = z.object({
  captionDoc: z.object({ type: z.literal("doc"), content: z.array(Node).optional() }),
});

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const parsed = Body.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "captionDoc 格式不正确" }, { status: 400 });

  const idParam = (await ctx.params).id;
  if (!/^\d+$/.test(idParam)) return NextResponse.json({ error: "群报不存在" }, { status: 404 });

  const result = await editCaption(BigInt(idParam), parsed.data.captionDoc as TiptapDoc);
  if (result.ok) return NextResponse.json({ ok: true, plainLength: result.plainLength });
  const status = result.code === "NOT_FOUND" ? 404 : result.code === "INVALID" ? 400 : 409;
  return NextResponse.json({ error: result.message, code: result.code }, { status });
}
