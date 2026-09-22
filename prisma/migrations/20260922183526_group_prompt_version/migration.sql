-- CreateTable
CREATE TABLE "GroupPromptVersion" (
    "id" BIGSERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupPromptVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupPromptVersion_kind_active_idx" ON "GroupPromptVersion"("kind", "active");

-- CreateIndex
CREATE UNIQUE INDEX "GroupPromptVersion_kind_version_key" ON "GroupPromptVersion"("kind", "version");


-- Seed v1 for both kinds = exactly the Phase-1 hardcoded behavior.
INSERT INTO "GroupPromptVersion" ("kind", "version", "prompt", "params", "active", "note") VALUES
('analysis', 1, '你是"群报 GroupBrief"的聊天编辑。我会给你一段群聊记录。请整理成一份图文简报的结构化草稿。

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

重要：title、summary、keyPoints 会拼成频道发布文案，合计控制在 300 字以内，宁短勿长。', '{"temperature": 0.3, "maxTokens": 4096}'::jsonb, true, 'Phase 1 硬编码默认值'),
('image', 1, '{imagePrompt}', '{}'::jsonb, true, 'Phase 1 硬编码默认值');
