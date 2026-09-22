// Prompt/provider-param versioning (Phase 3). GroupPromptVersion rows are
// append-only history; exactly one row per kind is active. Pure helpers here
// validate/merge params and assemble the final image prompt; the DB resolver
// falls back to the Phase-1 built-in defaults if the table is ever empty.

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ANALYSIS_SYSTEM, IMAGE_PROMPT_MAX } from "./prompts";

export const PROMPT_KINDS = ["analysis", "image"] as const;
export type PromptKind = (typeof PROMPT_KINDS)[number];

export const AnalysisParamsSchema = z.object({
  temperature: z.number().min(0).max(2).default(0.3),
  maxTokens: z.number().int().min(256).max(16384).default(4096),
  model: z.string().trim().min(1).optional(),
});

export const ImageParamsSchema = z.object({
  model: z.string().trim().min(1).optional(),
  size: z
    .string()
    .trim()
    .regex(/^\d+x\d+$/, "尺寸格式为 宽x高，如 1280x1280")
    .optional(),
});

export interface ActivePromptConfig {
  kind: PromptKind;
  /** Human-traceable label persisted onto runs/images, e.g. "analysis-v3". */
  versionLabel: string;
  prompt: string;
  params: unknown;
}

const BUILT_IN: Record<PromptKind, { prompt: string; params: unknown }> = {
  analysis: { prompt: ANALYSIS_SYSTEM, params: { temperature: 0.3, maxTokens: 4096 } },
  image: { prompt: "{imagePrompt}", params: {} },
};

export async function getActivePromptConfig(kind: PromptKind): Promise<ActivePromptConfig> {
  const row = await prisma.groupPromptVersion.findFirst({
    where: { kind, active: true },
    orderBy: { version: "desc" },
  });
  if (!row) {
    return { kind, versionLabel: `${kind}-v0-builtin`, ...BUILT_IN[kind] };
  }
  return {
    kind,
    versionLabel: `${kind}-v${row.version}`,
    prompt: row.prompt,
    params: row.params,
  };
}

/** Pure: effective analysis params, falling back to defaults on a corrupt row
 *  (save-time validation is strict; run-time resolution never kills the pipeline). */
export function effectiveAnalysisParams(
  raw: unknown,
): { temperature: number; maxTokens: number; model?: string } {
  const parsed = AnalysisParamsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : AnalysisParamsSchema.parse({});
}

/** Pure: image provider overrides, ignoring invalid entries. */
export function imageOverridesFrom(raw: unknown): { model?: string; size?: string } {
  const parsed = ImageParamsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/** Pure: template must leave a slot for the AI-assembled topic content. */
export function isValidImageTemplate(template: string): boolean {
  return template.includes("{imagePrompt}");
}

/** Pure: substitute the draft's imagePrompt into the versioned template. */
export function assembleImagePrompt(
  template: string,
  imagePrompt: string,
  cap: number = IMAGE_PROMPT_MAX,
): string {
  return template.replace("{imagePrompt}", imagePrompt).slice(0, cap);
}
