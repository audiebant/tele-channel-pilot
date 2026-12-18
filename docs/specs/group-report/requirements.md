# group-report 群报自动化 - Requirements Document

在现有 Telegram 频道后台新增 **Group Report Pipeline**：群消息采集/导入 → 标准化 → AI 理解 → 结构化草稿 → AI 生图 → 复用现有 Post 发布链路发送。核心原则：**新增的是业务能力，不是基础设施**——新增领域实体严格限定为 `GroupMessage / GroupReport / GroupReportImage`，鉴权/媒体存储/任务执行/发送/重试/发布状态/错误处理全部复用现有实现。

## Core Features

1. **采集/导入（渐进式）** — `GroupMessageSource` 统一接口产出 `NormalizedGroupMessage[]` 并落地为 `GroupMessage` 实体：V1 实现 `ManualImportSource`（手动导入，是正式 Source 而非临时分支）；V2 实现 `TelegramBotSource`（自动采集，凭据独立建表）。
2. **内容理解** — `GroupReportContext → GroupReportDraft`（title/summary/keyPoints/sentiment/topics/imagePrompt/sourceMessageIds）。AI 不直接产 Post；Draft 生成阶段即校验内容格式（纯段落 + bold/italic/link，caption ≤1024 字符），不留到 publish 阶段才报错。
3. **AI 生图** — `GroupReportDraft → GroupReportImage`，产物存 MinIO（复用 `getStorage()` seam），独立记录、可多次重试、多版本共存。
4. **转帖发布** — `to-post-adapter` 是唯一 Anti-Corruption Layer：把 `GroupReport/GroupReportImage` 翻译成**一次** `prisma.post.create({status:"SCHEDULED"})`，由现有每分钟 cron 认领 → `publishPost` → `settlePublish`（认领/退避/间隔/PostLog 全部免费接管，发布链路零改动）。
5. **状态回写闭环** — `GroupReport` 写入 `publishPostId` 后，必须有机制把 `Post` 最终结果（SUCCESS/FAILED）按 `publishPostId` 查回并同步到 `GroupReport.status`；状态机不允许永久卡在「已提交等待发布」。
6. **显式状态机 + 可追溯** — `IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY → PUBLISHED/FAILED`，保留 `sourceMessageIds / promptVersion / generatorVersion / publishPostId / errorCode / errorMessage`，任意阶段失败可单步重试。

## User Stories

- 作为编辑者，我要导入一段真实群消息并得到结构化图文简报，经人工确认后一键发到频道（V1 业务闭环）。
- 作为编辑者，我要在理解、生图、转帖任一环节失败时单独重试该环节，而不是从头再来。
- 作为管理员，我要绑定群采集 Bot 并配置定时自动出报，实现无人值守（V2）。
- 作为运维，我要追溯任一报告的完整生命周期：原始消息 → Draft 版本 → 生成图 → 发布结果。

## Acceptance Criteria

- [ ] **Phase 1**：Draft 生成阶段校验纯文本 ≤1024（`limitFor(true)`）、Tiptap 节点限于段落 + bold/italic/link（`lib/editor/schema.ts` 子集）；超限/越界判 Draft 失败并给出可读错误。
- [ ] **Phase 1**：`to-post-adapter` = 单次 Post INSERT（`status:"SCHEDULED"`）；`Post.authorId` 用当前操作者；不建 webhook、不碰 `proxy.ts`；现有发布链路（publish/retry/cron/settle）零 diff。
- [ ] **Phase 2**：状态机六态落地 + 状态回写机制生效；Post FAILED 能同步回 `GroupReport` 并可重新转帖。
- [ ] **静态检查**：`grep -rn "telegram/publish\|posts/settle\|telegram/client" lib/group-report/ app/api/group-report/` 输出为空（`constraints.ts`/`html-serializer.ts` 纯函数除外）。
- [ ] **Phase 4**：采集凭据表独立于 `BotConfig`（零外键零引用，AES-256-GCM 加密）；webhook 路由加入 `proxy.ts` 公开列表并自带 secret；产品侧明示隐私模式与「Bot 读不到历史消息」约束。
- [ ] **Phase 4 前置条件**（design.md v2.2）：未关闭隐私模式时来源页提示「当前只能收到 @bot 与回复 bot 的消息」并提供手动导入入口；前置条件（入群前 `/setprivacy` 或踢出重进、管理员备选）在产品文案里写明。
- [ ] **语料清洗**（design.md v2.2 Phase 1）：纯链接 / 广告词 / 无意义内容的消息不参与总结，原文保留，排除原因可审计、规则可调参。
- [ ] **Phase 5**：预置系统 `User` 作为全自动场景的 `Post.authorId`；状态回写在无人点击场景同样生效。
- [ ] JSON 边界：BigInt id 出 JSON 前 `String()`；`messageId` 用 `Number()`；i18n 新 key 补齐 `messages/{zh,en,ru}.json` 三份；Postgres enum 只加不删。

## Non-functional Requirements

- **性能**：AI 调用（理解/生图）为分钟级操作，状态留在 GroupReport 域，不阻塞请求线程、不塞进现有 cron 的认领事务。
- **安全**：采集凭据与 AI provider key 加密/环境变量管理，不进 git；webhook 端点自带 secret，不信任请求头身份。
- **兼容**：不引入 Redis/队列/第三方 auth SaaS（锁定决策）；不修改 `PostStatus` 语义；所有变更为纯增量（新表、新端点、新枚举值），现有 userspace 零破坏。
