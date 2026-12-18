# Telegram 群报机器人（Group Report Pipeline）
### 架构设计与 Claude Code 执行计划 · v2.3（工程结论收束版 · 仓库权威版）

> **修订记录（v2.2 → v2.3，2026-12-18）** —— 功能评估整改的群报线（`docs/specs/eval-fixes/` Task 8–13）全部落地，本文件同步为实际行为；设计细节以 eval-fixes 的 design.md（括号内 D 编号）为准：
> 1. 业务时钟：`APP_TZ`（`lib/time.ts`）——「昨天」（`dailyPeriod`）、`generateAt` 时刻（`isDueAt`）、转写里的时间戳、来源页与详情页的时间显示，一律按业务时区，不读服务器时区（生产容器是 UTC）（D6）。
> 2. 池子按 bot 分键：`GroupMessage.sourceConfigId`，去重键 `(sourceConfigId, externalId)`——`update_id` 只在一个 bot 内唯一；迁移前采集的旧行该列为空、无人读取，不做回填（D7）。
> 3. 采集健康：删除来源先 `deleteWebhook`（best-effort，结果随响应回报）；`POST /sources/[id]/check` = `getWebhookInfo` + 池子统计，只读；隐私模式按行为检测（注册满 1 小时 + 有消息 + 普通消息 0 条 → `privacy`；无消息 → `silent`），只出横幅并给手动导入入口，从不阻断；来源页写明完整前置条件（D8、D9）。
> 4. 语料清洗：读时纯函数 `excludeReason()`（`link_only` / `ad` / `meaningless`），池子永不改写；排除结果记在该份 `GroupReport.excludedJson`；`MIN_MESSAGES` 按清洗后计；清洗后为空 → `AI_NO_CLEAN_MESSAGES`（D10）。
> 5. 取数上限：原始最多最近 5000 条，转写最多最近 2000 条并在开头注明（D13）。
> 6. 人工确认可编辑：`PATCH /api/group-report/runs/[id]` 只替换 `draftJson.captionDoc`（`DRAFT_READY` / `IMAGE_READY` / `FAILED(POST_*)` 可改，条件写入），校验沿用 `draft-constraints`，编辑器只注册校验允许的节点与格式；新文案末行 `主题：` 取 `draft.topics`，已存文案不动（D11）。
> 7. 自动出报：`SourceConfig.autoPublish`（默认关——跑完分析与生图停在 `IMAGE_READY`，由人点 ③）；分析 / 生图因临时错误（网络、超时、5xx）失败时同一步自动重试一次，配置缺失、结构错误、校验失败不重试，重试记录在 `errorMessage`（D12）。
>
> **修订记录（v2.1 → v2.2，2026-12-18）** —— 设计对话副本（「v2 工程结论收束版」）里有两条需求在 v2.1 落盘时没有带入，现并回：
> 1. §3 模块树 `context-builder.ts` 注释与 Phase 1 新增「语料清洗」条目（排除判定读取时现算、记录在报告上，见条目下的实现决策）。
> 2. Phase 4 新增「隐私模式前置条件」条目（入群前 `/setprivacy`、管理员备选、未满足时提示并回退手动导入）。
> 实现设计与任务拆分见 `docs/specs/eval-fixes/`。本文件仍为权威版本。
>
> **修订记录（v2 → v2.1，2026-09-22）** —— 以设计对话定稿的 v2 为基底，仅做以下 4 处修订，无其他改动：
> 1. §3 模块树 Prisma 注释原文「复用 BotConfig（TelegramBotSource 关联同一 Bot token）」与 §3.1/§6 的 Bot 身份隔离决策矛盾，改为独立凭据表 `SourceConfig`。
> 2. §5 标题与结尾的「四个边界/这四条」计数漏改，订正为五条。
> 3. §5 不变量 3 的职责清单与 §3 正文对齐（消除「DB 写入之外的职责」歧义）。
> 4. §6 启动 Prompt 结尾的「请先完成 Phase 0」更新为 Phase 0 已完成、直接进 Phase 1（审计结论见 §7 附录）。
> claude.ai artifact 本 session 不可写；本文件为权威版本。

---

## 0. 工程结论

不是"新增一个群报项目"，而是在现有 Telegram 频道后台上新增一条 **Group Report Pipeline**：

```text
群消息
  ↓
采集 / 导入
  ↓
消息标准化
  ↓
内容理解
  ↓
群报结构化草稿
  ↓
AI 生图
  ↓
复用现有 Post
  ↓
buildSendDescriptor
  ↓
publishPost
  ↓
settlePublish
```

真正需要新增的领域能力只有三块：

```text
GroupMessage
GroupReport
GroupReportImage
```

以下原则上**不重新设计**，全部复用现有实现：

```text
鉴权
媒体存储
任务执行
发送
发送重试
发布状态
错误处理
```

---

## 1. 四个架构边界

### 边界一：采集层与理解层彻底解耦
`Telegram → AI` 不允许直接耦合，中间必须存在标准化消息模型：

```text
TelegramMessage
      ↓
NormalizedGroupMessage
      ↓
GroupReportContext
```

未来无论是手动导入、Telegram Bot、Telegram Client、文件导入、历史聊天记录，都只是不同的 `MessageSource` 实现，不影响下游。

### 边界二：AI 不直接产最终 Post
AI 只负责输出 `GroupReportDraft`：

```text
{
  title,
  summary,
  keyPoints[],
  sentiment,
  topics[],
  imagePrompt,
  sourceMessageIds[]
}
```

业务层负责把它转换成：

```text
GeneratedImage
        ↓
Post
```

这样 AI 输出格式的演进（换模型、改 prompt 结构）不会污染现有发布模型。

### 边界三：V1 手动导入是正式 Source，不是临时分支
从一开始就抽象接口，而不是写 `if (manualImport) ...`：

```text
GroupMessageSource
├── ManualImportSource
├── TelegramBotSource       // V2
└── TelegramClientSource    // 后续
```

V1 只是实现了第一个 Adapter。未来自动采集是"新增一个 Source"，不是重做整个群报系统。

### 边界四：显式状态机，不用 boolean 拼凑
```text
IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY → PUBLISHED
                                                                       ↘ FAILED
```

并保留可追溯字段：

```text
sourceMessageIds
promptVersion
generatorVersion
publishPostId
errorCode
errorMessage
```

有了这些字段，才能真正做到重新理解、重新生图、重新发布、单独重试、版本对比、审计追踪。

---

## 2. 系统架构（对齐上面四个边界）

```mermaid
flowchart LR
    A[Telegram 群消息] --> S1(MessageSource<br/>ManualImport / Bot / Client)
    S1 --> N[NormalizedGroupMessage]
    N --> C[(GroupMessage)]
    C --> U[GroupReportContext]
    U --> D(内容理解 · AI Provider)
    D --> R[GroupReportDraft]
    R --> G(生图 · Image Provider)
    G --> I[(GroupReportImage)]
    I --> P[包装成 Post]
    P --> J[复用现有链路<br/>buildSendDescriptor→publishPost→settlePublish]
    J --> K[Telegram 群/频道]
```

`GroupReport` 是贯穿 `理解 → 草稿 → 生图 → 发布` 全程的状态机载体，`GroupMessage` 是采集层的落地实体，`GroupReportImage` 是生图产物的独立记录（可多次重试、多版本共存）。

---

## 3. 模块边界（落到现有目录结构）

```
app/api/group-report/
  sources/                   # GroupMessageSource（群）配置 CRUD
  runs/                      # GroupReport 触发、列表、详情、retry、regenerate-image、publish
  prompts/                   # Prompt / Provider 参数版本化
  webhook/                   # TelegramBotSource 的接入点（V2 才启用，需加入 proxy.ts 公开路径）

lib/group-report/
  sources/
    manual-import-source.ts  # V1：解析上传文件 → NormalizedGroupMessage
    telegram-bot-source.ts   # V2
    telegram-client-source.ts# 后续
  normalize.ts                # TelegramMessage → NormalizedGroupMessage
  context-builder.ts          # NormalizedGroupMessage[] → GroupReportContext（含语料清洗：排除噪声消息，只决定"是否参与总结"，不修改群内消息）
  analysis-provider.ts        # GroupReportContext → GroupReportDraft（AI Provider seam）
  image-provider.ts           # GroupReportDraft → GroupReportImage（Image Provider seam）
  to-post-adapter.ts          # GroupReportImage → 最小 Post 结构（复用现有发布链路的唯一入口）
  run-state-machine.ts        # GroupReport 状态流转 + claim 逻辑（对照 lib/posts/settle.ts）

prisma/schema.prisma          # 新增 GroupMessage / GroupReport / GroupReportImage
                               # TelegramBotSource 凭据独立建表（SourceConfig），不复用 BotConfig：
                               # BotConfig 是"往频道发消息"的信任域，群消息读取是"群成员"信任域，两者不可共享
```

**Phase 0 审计确认了一个比原设计更优的实现形态**：`to-post-adapter.ts` 甚至不需要调用 `publish.ts` / `settle.ts` 本身——现有 cron 只认 `status='SCHEDULED' AND scheduledAt<=NOW()`，adapter 只需要做**一次 `prisma.post.create({ status: "SCHEDULED", scheduledAt: now+ε, ... })`**，剩下的认领、429 退避、间隔控制、PostLog 审计全部由现有 cron 免费接管。"防火墙规则"因此从"只有 adapter 能调 publish"降级为一个更强的版本——**没有可绕的调用路径，因为压根没有别的路径可用**。

```text
GroupReport / GeneratedImage
            ↓
  prisma.post.create({ status: "SCHEDULED", scheduledAt: now+ε, ... })
            ↓
  现有 cron 认领 → publishPost → settlePublish（一行代码不动）
```

**`to-post-adapter.ts` 因此职责更窄，也更纯粹**——它只做一件事：把 `GroupReport/GeneratedImage` 翻译成一次符合现有 `Post` 表结构的 INSERT。它**不允许**顺便承担：

```text
AI 逻辑
Telegram API 调用
发布重试
状态机流转（GroupReport 自身的状态机在 run-state-machine.ts 里，不在这里）
```

这几件事分别属于 `analysis-provider.ts / image-provider.ts`（AI 逻辑）、`lib/telegram/publish.ts`（API 调用与重试，已存在不重写）、`run-state-machine.ts`（GroupReport 状态机）各自的职责。

**但这个更优形态也带来一个原设计没有覆盖的缺口，必须补上**：adapter 是"发射后不管"的单次 INSERT，`GroupReport` 状态机在写完 `publishPostId` 之后并不知道这条 Post 最终是 `SUCCESS` 还是 `FAILED`——cron 是异步认领的。所以需要一个轻量的**状态回写机制**：一个短周期任务（或复用 cron 的收尾钩子）按 `publishPostId` 查回 `Post.status`，把结果同步成 `GroupReport.status = PUBLISHED / FAILED`。这不是可选项——没有这一步，`GroupReport` 状态机会永久卡在"已提交等待发布"，Phase 2 的"单步重试"和 Phase 6 的"审计追踪"都会失效。

---

### 3.1 Phase 0 审计确认的其他关键决策点

| 决策点 | 审计发现 | 处理方式 |
|---|---|---|
| Bot 身份 | `BotConfig` 的 token 是"往频道发消息"的 bot 身份；读群消息需要"群成员"身份，是两个信任域，且 `BotConfig` 已和 `Post.channelId` FK、发布语义耦合死 | `MessageSource`（尤其 `TelegramBotSource`）必须有自己独立的凭据表，**不允许**塞进 `BotConfig` |
| 内容格式收窄 | 编辑器禁用了 headings/lists/blockquote（`lib/editor/schema.ts`），HTML serializer 只支持子集；带图 caption 上限 1024 字符（`constraints.ts`） | `GroupReportDraft` 的 AI 输出必须在生成阶段就约束为"纯段落 + bold/italic/link"，且 caption 长度校验放在 **Draft 生成时**，不能等到 publish 阶段才报错 |
| 作者身份 | `Post.authorId` 必填，系统生成的帖子仍需要一个真实存在的作者 | 现在就定：Phase 1（人工转换）用点击者本人；Phase 5（全自动）需要预先建一个系统 `User`，不要留到那时候现场决定 |
| webhook 鉴权 | `proxy.ts` 用白名单机制放行无 cookie 端点（`/api/cron` 是现成先例） | Phase 4 的 webhook 路由必须显式加入 `proxy.ts` 公开列表，否则 401 到死 |

这四点连同"状态回写机制"，是 Phase 0 审计相对于原设计新增的、必须在写代码前锁定的决策，已写进 Phase 1 / Phase 5 的验收标准和启动 Prompt。

---

## 4. Claude Code 执行计划

### Phase 0 · 只审计，不改代码（✅ 已完成，2026-09-22，结论见 §7 附录）
- 读 `CLAUDE.md`、`prisma/schema.prisma`、`lib/telegram/*`、`lib/posts/settle.ts`。
- **审计结论必须逐条回答以下 8 个问题**，不产出代码：
  1. 现有 Telegram 接入在哪里？
  2. 现有 Post 模型是什么？
  3. `publish → settle` 的真实调用链是什么？
  4. 媒体存储如何复用？
  5. 现有任务/队列机制是什么？
  6. 哪些能力可以直接复用？
  7. 哪些地方确实需要新增？
  8. 哪些地方存在架构冲突？

### Phase 1 · 手动导入 → 理解 → 生图 → 人工确认
- 只实现 `ManualImportSource` 这一个 `MessageSource` Adapter，其余两个先留空实现或接口占位。
- 目标是验证业务闭环：真实群消息 → 正确理解 → 可接受图片 → 正确包装成 Post → 现有发布链路成功发送（发送这一步可以先人工点击触发，不做定时）。
- `GroupReportDraft` 生成阶段即约束输出为"纯段落 + bold/italic/link"，caption 长度在此阶段校验（≤1024 字符），不留到 publish 阶段才报错。
- `to-post-adapter.ts` 落地为一次 `prisma.post.create({status:"SCHEDULED",...})`；`Post.authorId` 先用当前点击确认的人工操作者。
- **工程纪律：本阶段不允许为"未来自动化"预先改造 Telegram 接入层**（不建 webhook、不碰 `proxy.ts`），避免同时改造采集层、AI 层、发布层三件事。
- **语料清洗**：在 `context-builder.ts` 内实现为可配置规则（纯链接消息、命中简单广告词、过短无意义消息）。被排除的消息仍保留在 `GroupMessage` 中并标记 `excludedReason`，用于审计与调参，不物理删除。本项目不做群消息审核，群里的广告不会被清理，只是不参与群报总结。验收：用真实样本验证噪声被排除、正常消息不被误排。
  - *实现决策（v2.2）*：排除是（消息 × 规则）的函数，而规则要调参——标记落在消息行上会随规则变化过期。所以判定在读取时由纯函数现算，不写回消息行；排除结果（消息 id + 原因）记录在该份 `GroupReport.excludedJson` 上，供审计与调参。`GroupMessage` 不加列，webhook 与手动导入两条入库路径零改动；自动出报的"最少消息数"按清洗后的条数计。详见 `docs/specs/eval-fixes/design.md` D10。

### Phase 2 · 完整状态机 + UI
- 落地 `IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY → PUBLISHED/FAILED`，及可追溯字段。
- 补上 Phase 0 审计发现的**状态回写机制**：按 `publishPostId` 查回 `Post.status`，同步成 `GroupReport.status`，没有这一步状态机会卡死。
- 页面：来源管理、Run 列表/详情（单步重试）、历史检索。

### Phase 3 · Prompt / AI Provider / 生成参数版本化
- `analysis-provider.ts`、`image-provider.ts` 的参数与 prompt 可编辑、可版本、可回滚。

### Phase 4 · Telegram 自动采集
- 实现 `TelegramBotSource`，使用独立于 `BotConfig` 的凭据表（群成员身份与频道发布身份是两个信任域，不可复用同一张表）。
- webhook 路由接入 `proxy.ts` 公开列表；前提是群主已关闭 Bot 隐私模式（`/setprivacy`），需在产品侧提前告知这一硬约束；且 Bot API 读不到历史消息，只能收到入群后的新消息。
- **隐私模式前置条件（产品文案必须提前告知）**：本项目只读群消息，bot 以普通成员身份加入，因此必须让群主用 `@BotFather /setprivacy` 关闭隐私模式，且要在 bot 入群之前做（或踢出重进）。备选是把 bot 设为群管理员，按 Telegram 文档管理员 bot 不受隐私模式限制（需实测），但这会给"只读"凭据授予不必要的管理权限，不作为默认方案。未满足前置条件时，后台应提示"当前只能收到 @bot 与回复 bot 的消息"，并回退到手动导入路线。
  - *补充（v2.2）*：Telegram 官方 FAQ 原文 "Bot admins and bots with privacy mode disabled will receive all messages except messages sent by other bots"——管理员备选在文档层面成立；同页还有一句"任何模式下 bot 都收不到其他 bot 的消息"。"未满足前置条件"没有 API 可查（那是 BotFather 的设置），按行为检测：隐私模式开着时 bot 只收得到命令、对自己的回复、自己发的消息，来源页据此提示并给出手动导入入口。详见 `docs/specs/eval-fixes/design.md` D9。

### Phase 5 · 复用现有发布链路自动发送
- 定时任务（沿用现有 per-minute cron + `SELECT FOR UPDATE SKIP LOCKED` 模式，不引入队列）驱动 `to-post-adapter.ts` 自动发布。
- 落地系统 `User` 作为全自动场景下的 `Post.authorId`（现在锁定，不要到这一阶段现场决定）。
- 确认状态回写机制在无人工点击的全自动场景下同样生效。

### Phase 6 · 幂等 / 重试 / 去重 / 监控 / 数据清理
- `group_source_id + period_start` 唯一约束防重复生成；日志字段对齐现有 cron worker。

---

## 5. 架构不变量（五条；多轮 Loop 开发时的自检清单）

如果后续用 Claude Code 做持续迭代（Loop 模式），以下五条应作为**每一轮必须自检、不可破坏**的架构不变量，而不只是一次性设计建议：

1. **`MessageSource`**：任何新增的采集方式必须是一个新的 `MessageSource` 实现，业务层只能看到 `GroupMessageSource.fetch(...) → NormalizedGroupMessage[]`，不允许出现 `if (telegramBot) / if (manual)` 式的分支污染业务层。
2. **`GroupReportDraft`**：理解（消息 → Draft）和生成（Draft → 图片）必须可以独立测试、独立替换，不允许把两者写进同一个不可拆分的函数。
3. **`to-post-adapter.ts`**：只做 `GroupReport/GeneratedImage → 一次 Post INSERT` 的翻译，不得调用 `publish.ts` / `settle.ts`，也不得顺便承担 AI 逻辑、Telegram API 调用、发布重试、状态机流转。
4. **现有 Publish Pipeline**：`buildSendDescriptor / publishPost / settlePublish` 保持只读引用，不被修改、不被绕过；理想情况下新代码里不应出现对它们的直接调用。
5. **状态回写闭环**：`GroupReport` 写入 `publishPostId` 后，必须有机制把 `Post` 的最终结果（`SUCCESS`/`FAILED`）同步回 `GroupReport.status`，不允许状态机卡在"已提交待发布"。

每一轮迭代提交前，建议让 Claude Code 对照这五条自检一次，而不是只跑 `typecheck / lint / test`。

---

## 6. 交给 Claude Code 的启动 Prompt

> 完整可粘贴版本见同目录 **`KICKOFF.md`**（已更新为 Phase 0 完成态，从 Phase 1 直接开始）。

---

## 7. 附录：Phase 0 审计结论（2026-09-22，本仓库实测）

1. **Telegram 接入只有出站没有入站**：`lib/telegram/client.ts` 仅被 publish 方向调用（sendMessage/sendPhoto/sendVideo/sendMediaGroup）；登录 bot（env `TELEGRAM_BOT_TOKEN`）只验 Login Widget hash。无 getUpdates/webhook——`MessageSource` 是唯一真正的新基础设施面。
2. **Post 模型扁平 jsonb**（`prisma/schema.prisma:90-112`）：`contentJson`（Tiptap，仅文字）与 `mediaJson`（MinIO 引用）正交。adapter 产出 = 文字 doc + `[{key, type:"image"}]`，无需往 Tiptap 塞图片节点。
3. **publish→settle 链**：三入口（同步发布/retry/cron）同构——`publishPost()`（`lib/telegram/publish.ts:31`）→ `buildSendDescriptor`（按媒体数量路由，`lib/telegram/payload.ts:43`）→ `executeSend`（MinIO 取字节 → multipart `attach://`）→ `settlePublish`（状态翻转 + PostLog + 频道失效，`lib/posts/settle.ts:8`）。
4. **媒体全量复用**：`getStorage().put/get`（`lib/media/storage-adapter.ts`）+ `/api/media/file?key=` 代理预览，零改动；key 规则见 `app/api/media/upload/route.ts:26`，值得抽 mint helper 共用。
5. **无队列是锁定决策**：唯一异步机制 = 每分钟 cron curl `/api/cron/publish-due-posts`（`x-cron-secret` 鉴权，`proxy.ts:29` 白名单），`FOR UPDATE SKIP LOCKED` 认领后 tx 外发送、429 按 `retry_after` 退避。AI 生成的状态必须留在 GroupReport 域，驱动方式照抄 claim 模式。
6. **复用清单**：publish 全链路、媒体 seam、BotConfig、PostLog 模式、claim 配方、`errors.ts` 单源错误分类、auth/guards、编辑器 + html-serializer。
7. **必须新增**：MessageSource（入站采集，全项目唯一真正的新基础设施）、GroupMessage/GroupReport/GroupReportImage 域表、AI provider client（理解 + 生图，新外部依赖）、`/group-report` UI、`to-post-adapter.ts`（约 50 行）、Phase 4 的 SourceConfig 凭据表。
8. **冲突点（→ §3.1 四决策 + 状态回写不变量）**：Bot 身份两信任域；格式子集 + caption 1024 前置校验；authorId 必填；webhook 过 proxy；INSERT-based adapter 的状态回写缺口。**净侵入为零**：新东西全长在 group-report 新域，与旧域之间只有一次 `post.create`。
