// Prompt assembly for the group report pipeline (Phase 1: hardcoded v1;
// Phase 3 makes these editable/versioned). The analysis prompt embeds the
// exact JSON schema because the GLM endpoint only supports json_object mode,
// not json_schema — the contract is enforced client-side in draft-constraints.

import type { GroupReportContext, GroupReportDraft } from "./types";

export const ANALYSIS_PROMPT_VERSION = "analysis-v1";
export const IMAGE_PROMPT_VERSION = "image-v1";

// glm-image accepts at most 1000 prompt characters.
export const IMAGE_PROMPT_MAX = 1000;

const ANALYSIS_SYSTEM = `你是"群报 GroupBrief"的聊天编辑。我会给你一段群聊记录。请整理成一份图文简报的结构化草稿。

只依据聊天记录，不编造事实；保留群友真实昵称；合并重复讨论，过滤纯表情、刷屏和无意义寒暄。

输出一个 JSON 对象，只包含以下字段：
{
  "title": "群报标题，20 字以内，有记忆点",
  "summary": "今天概览，1-2 句话",
  "keyPoints": ["3-6 条要点，每条 40 字以内，一条一个话题"],
  "sentiment": "整体情绪一词，如：热烈 / 轻松 / 争论 / 平静",
  "topics": ["话题短标签，2-5 个"],
  "theme": "一句话视觉主题方向：为当天的群报定一个统一的美术方向（漫画风格、色彩、材质、气质），可参考老报纸、港漫、时尚杂志、像素、综艺舞台等风格，选最贴合当天内容气质的",
  "imagePrompt": "与 theme 一致的完整中文生图提示词：一张竖版中文漫画信息图（群报），包含 4-8 个话题分区、每区内部用 2-4 格漫画分镜（大小错落，禁止平均九宫格）、画面要表现群友在讨论（互相指、吐槽、围观、看手机）、每个话题区清楚标注话题短标题和参与群友昵称、头条话题面积最大、只出现短标题/昵称/一句主气泡（来自原聊天）、整体像一张完整的漫画报纸"
}

重要：title、summary、keyPoints 会拼成频道发布文案，合计控制在 300 字以内，宁短勿长。`;

export function buildAnalysisMessages(
  ctx: GroupReportContext,
): { role: "system" | "user"; content: string }[] {
  const statLine = `（共 ${ctx.messageCount} 条消息、${ctx.participantCount} 位群友参与）`;
  return [
    { role: "system", content: ANALYSIS_SYSTEM },
    { role: "user", content: `【群聊记录】${statLine}\n${ctx.transcript}` },
  ];
}

export function buildImagePrompt(draft: GroupReportDraft): string {
  return draft.imagePrompt.slice(0, IMAGE_PROMPT_MAX);
}
