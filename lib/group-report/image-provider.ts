// Image provider: final prompt → image bytes via an OpenAI-compatible
// /images/generations endpoint. GLM returns a 30-day temporary URL — the
// bytes are downloaded server-side immediately and stored to MinIO by the
// caller. b64_json responses (OpenAI-style) are handled defensively.

import { isTransientProviderError, joinUrl, postJson, ProviderHttpError } from "./openai-compat";
import {
  assembleImagePrompt,
  getActivePromptConfig,
  imageOverridesFrom,
  isValidImageTemplate,
} from "./prompt-config";

const GENERATE_TIMEOUT_MS = 240_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export type ImageResult =
  | { ok: true; bytes: Buffer; mimeType: string; model: string; prompt: string; promptVersion: string }
  | { ok: false; code: string; message: string; transient?: true };

export type ParsedImageResponse =
  | { kind: "url"; url: string }
  | { kind: "b64"; base64: string }
  | { kind: "error"; code: string; message: string };

/** Classify a provider response into url / b64 / error. Pure. */
export function parseImageResponse(json: unknown): ParsedImageResponse {
  const j = json as { error?: { code?: unknown; message?: unknown }; data?: { url?: unknown; b64_json?: unknown }[] };
  if (j?.error) {
    return {
      kind: "error",
      code: String(j.error.code ?? "IMAGE_PROVIDER_ERROR"),
      message: String(j.error.message ?? "生图服务返回错误"),
    };
  }
  const first = j?.data?.[0];
  if (typeof first?.url === "string" && first.url.length > 0) return { kind: "url", url: first.url };
  if (typeof first?.b64_json === "string" && first.b64_json.length > 0) {
    return { kind: "b64", base64: first.b64_json };
  }
  return { kind: "error", code: "IMAGE_EMPTY_RESPONSE", message: "生图服务未返回图片" };
}

/** Map a response mime type onto the storage key extension. Pure. */
export function extForMime(mimeType: string): string {
  if (mimeType.includes("jpeg")) return "jpg";
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "bin";
}

function envConfig(overrides: { model?: string; size?: string }) {
  const baseUrl = process.env.IMAGE_BASE_URL;
  const apiKey = process.env.IMAGE_API_KEY;
  const model = overrides.model ?? process.env.IMAGE_MODEL;
  const size = overrides.size ?? process.env.IMAGE_SIZE?.trim() ?? null;
  const missing = [
    !baseUrl && "IMAGE_BASE_URL",
    !apiKey && "IMAGE_API_KEY",
    !model && "IMAGE_MODEL（或 prompt 参数里的 model）",
  ].filter((v): v is string => v !== false);
  if (missing.length > 0) return { ok: false as const, missing };
  return { ok: true as const, baseUrl: baseUrl!, apiKey: apiKey!, model: model!, size };
}

export async function generateReportImage(draftImagePrompt: string): Promise<ImageResult> {
  const active = await getActivePromptConfig("image");
  // A corrupt/placeholder-less template falls back to the built-in passthrough.
  const template = isValidImageTemplate(active.prompt) ? active.prompt : "{imagePrompt}";
  const prompt = assembleImagePrompt(template, draftImagePrompt);

  const cfg = envConfig(imageOverridesFrom(active.params));
  if (!cfg.ok) {
    return { ok: false, code: "AI_CONFIG_MISSING", message: `生图配置缺失：${cfg.missing.join("、")}` };
  }

  let json: unknown;
  try {
    json = await postJson(
      joinUrl(cfg.baseUrl, "/images/generations"),
      cfg.apiKey,
      { model: cfg.model, prompt, ...(cfg.size ? { size: cfg.size } : {}) },
      GENERATE_TIMEOUT_MS,
    );
  } catch (e) {
    const detail = e instanceof ProviderHttpError ? `${e.code}: ${e.message}` : String(e);
    return {
      ok: false,
      code: "IMAGE_REQUEST_FAILED",
      message: `生图服务调用失败（${detail}）`,
      ...(isTransientProviderError(e) ? { transient: true as const } : {}),
    };
  }

  const parsed = parseImageResponse(json);
  if (parsed.kind === "error") {
    return { ok: false, code: `IMAGE_${parsed.code}`, message: parsed.message };
  }

  if (parsed.kind === "b64") {
    return {
      ok: true,
      bytes: Buffer.from(parsed.base64, "base64"),
      mimeType: "image/png",
      model: cfg.model,
      prompt,
      promptVersion: active.versionLabel,
    };
  }

  try {
    const res = await fetch(parsed.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok) {
      const transient = res.status >= 500;
      return { ok: false, code: "IMAGE_DOWNLOAD_FAILED", message: `图片下载失败（HTTP ${res.status}）`, ...(transient ? { transient: true as const } : {}) };
    }
    const contentType = res.headers.get("content-type") ?? "";
    const mimeType = contentType.startsWith("image/") ? contentType.split(";")[0] : "image/png";
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0) {
      return { ok: false, code: "IMAGE_DOWNLOAD_FAILED", message: "图片下载内容为空" };
    }
    return { ok: true, bytes, mimeType, model: cfg.model, prompt, promptVersion: active.versionLabel };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    // Reaching here means the fetch itself failed (network/timeout) — a rejected
    // status returned above.
    return { ok: false, code: "IMAGE_DOWNLOAD_FAILED", message: `图片下载失败（${detail}）`, transient: true };
  }
}
