// Analysis provider: GroupReportContext → GroupReportDraft via an
// OpenAI-compatible chat completions endpoint. Errors carry a step-prefixed
// code (AI_*) so Phase 2 can retry this step alone.

import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import type { GroupReportContext, GroupReportDraft } from "./types";
import { validateDraft } from "./draft-constraints";
import { ANALYSIS_PROMPT_VERSION, buildAnalysisMessages } from "./prompts";
import { joinUrl, postJson, ProviderHttpError } from "./openai-compat";

const REQUEST_TIMEOUT_MS = 120_000;

export type AnalysisResult =
  | { ok: true; draft: GroupReportDraft; captionDoc: TiptapDoc; promptVersion: string; model: string }
  | { ok: false; code: string; message: string };

/** Strip markdown fences/whitespace, then parse a bare JSON object. Pure. */
export function parseAnalysisContent(content: string):
  | { ok: true; data: unknown }
  | { ok: false; message: string } {
  const stripped = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  if (!stripped.startsWith("{")) {
    return { ok: false, message: "模型输出不是 JSON 对象" };
  }
  try {
    return { ok: true, data: JSON.parse(stripped) };
  } catch {
    return { ok: false, message: "模型输出 JSON 解析失败" };
  }
}

interface ChatResponse {
  choices?: { message?: { content?: string } }[];
}

function envConfig(): { ok: true; baseUrl: string; apiKey: string; model: string } | { ok: false; missing: string[] } {
  const baseUrl = process.env.AI_BASE_URL;
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL;
  const missing = [
    !baseUrl && "AI_BASE_URL",
    !apiKey && "AI_API_KEY",
    !model && "AI_MODEL",
  ].filter((v): v is string => v !== false);
  if (missing.length > 0) return { ok: false, missing };
  return { ok: true, baseUrl: baseUrl!, apiKey: apiKey!, model: model! };
}

export async function runAnalysis(
  ctx: GroupReportContext,
  sourceMessageIds: string[],
): Promise<AnalysisResult> {
  const cfg = envConfig();
  if (!cfg.ok) {
    return { ok: false, code: "AI_CONFIG_MISSING", message: `AI 配置缺失：${cfg.missing.join("、")}` };
  }

  let content: string;
  try {
    const res = await postJson<ChatResponse>(
      joinUrl(cfg.baseUrl, "/chat/completions"),
      cfg.apiKey,
      {
        model: cfg.model,
        messages: buildAnalysisMessages(ctx),
        temperature: 0.3,
        max_tokens: 4096,
        response_format: { type: "json_object" },
      },
      REQUEST_TIMEOUT_MS,
    );
    content = res.choices?.[0]?.message?.content ?? "";
  } catch (e) {
    const detail = e instanceof ProviderHttpError ? `${e.code}: ${e.message}` : String(e);
    return { ok: false, code: "AI_REQUEST_FAILED", message: `理解服务调用失败（${detail}）` };
  }

  if (!content.trim()) {
    return { ok: false, code: "AI_BAD_JSON", message: "模型返回了空内容" };
  }
  const parsed = parseAnalysisContent(content);
  if (!parsed.ok) {
    return { ok: false, code: "AI_BAD_JSON", message: parsed.message };
  }

  // sourceMessageIds are server-computed — whatever the model echoed is overwritten.
  const validated = validateDraft(parsed.data);
  if (!validated.ok) {
    return { ok: false, code: "DRAFT_VALIDATION_FAILED", message: validated.message };
  }
  const draft: GroupReportDraft = { ...validated.draft, sourceMessageIds };

  return {
    ok: true,
    draft,
    captionDoc: validated.captionDoc,
    promptVersion: ANALYSIS_PROMPT_VERSION,
    model: cfg.model,
  };
}
