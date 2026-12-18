# eval-fixes - Design Document

需求见 `requirements.md`。原则不变：Tiptap JSON 单一事实源、按媒体数量路由、`settlePublish` 单点、错误分类单源在 `lib/telegram/errors.ts`、`lib/telegram/client.ts` 零业务逻辑、群报防火墙（`lib/group-report/**`、`app/api/group-report/**`、`app/group-report/**` 不 import 发布链路）。每一项都是“消掉一个特殊情况”，不是加分支。

## 0. 通用：业务时区

- 新增 `lib/time.ts`（纯函数，有单测）：
  - `APP_TZ` = `process.env.APP_TZ ?? "Asia/Shanghai"`。
  - `zonedParts(date, tz)` → 该时区下的年月日时分（`Intl.DateTimeFormat … formatToParts`）。
  - `zonedWallToUtc(y, m, d, h, min, tz)` → 该时区墙钟时间对应的 UTC 瞬时（先按 UTC 猜一个瞬时，再用该瞬时处的偏移修正一次）。
  - `formatInAppZ(date)` → 面板显示用（`YYYY-MM-DD HH:mm`）。
- 服务器本地时区不再参与任何业务判断或显示。浏览器里的 `datetime-local` 本来就是浏览器本地时间，编辑器的排期回显只需把 ISO 瞬时转成本地墙钟。

## 1. 图文线

### D1 状态闸门
- 路由：`publish` / `schedule` 共用一个判断——`DRAFT`、`FAILED`、`SCHEDULED` 放行；`PUBLISHED` → 409「该帖子已发布，请使用“原地更新到频道”」；`SENDING` → 409「该帖子正在发送中」。拒绝发生在任何 Telegram 调用与 PostLog 之前。
- 历史动作由**发之前的状态**决定：`FAILED` 帖再次发送记 `RETRY`，其余记 `PUBLISH`。于是“立即发布”和“重试”在失败帖上是同一条路径，路由不再依赖前端传 `action`。
- 编辑器：`PUBLISHED` 不渲染“立即发布”“定时发布”（原地更新 / 撤回已在）；`SENDING` 两者禁用。

### D2 相册消息 id 数组
- `Post.telegramMessageId BigInt?` → `Post.telegramMessageIds BigInt[]`（缺省 `[]`）。迁移：加列 → `UPDATE … SET "telegramMessageIds" = ARRAY["telegramMessageId"]` → 删旧列。单一事实源，不留两份。
- `publishPost` 的结果带 `messageIds: number[]`（`sendMediaGroup` 的整个数组，单条消息即一个元素）；`settlePublish` 整体写回。
- 撤回：逐个 `deleteMessage`；“message to delete not found”视为已删；只要还有一条没删掉就记 `RETRACT FAILURE`（今天撤回失败不写历史，一并补上）。
- 原地更新：单媒体照旧 `editMessageMedia`；相册逐条 `editMessageMedia`（媒体字节来自 MinIO，说明只挂第一条）。路由里的“相册请撤回后重发”分支删除。
- 导入（`lib/posts/claim.ts`）、历史页、e2e 脚本改读数组。

### D3 排期
- 回显：`EditClient` 用 `toDatetimeLocalValue(iso)`（浏览器本地墙钟）替代 `iso.slice(0,16)`。
- 列表：新增“排期”列，`formatInAppZ(scheduledAt)`；`已排期` 且时间已过的行给出提示色。
- 取消排期：`DELETE /api/posts/[id]/schedule` → `SCHEDULED → DRAFT`、`scheduledAt = null`、PostLog `UNSCHEDULE`（新增枚举值，`errorMessage` 记原定时间）。仅 `SCHEDULED` 可取消。

### D4 超限保护
- `overLimit` 的原因对象同时驱动四个按钮（立即发布 / 定时发布 / 重试 / 原地更新）的 `disabled` 与 `title`。
- `schedule` 路由在落库前调用 `buildSendDescriptor` 做与发布相同的校验，失败 400 + 可读原因。
- `errors.ts`：超长匹配扩为 `message is too long` 与 `MESSAGE_TOO_LONG` 两种措辞。

### D5 上传校验
- 服务端（权威）：`image/*` 只收 JPEG / PNG / WebP 且 ≤10MB（GIF、SVG 直接 400「Telegram 不支持该图片格式」）；`video/*` ≤50MB。
- 客户端：选文件后即按同一规则预检，给出即时提示。
- 图片宽高和 ≤10000 的限制本轮不做（需要图片解码器），仍由发布时 Telegram 的错误映射兜底。

## 2. 群报线

### D6 业务时区落地
- `auto-driver.ts`：`dailyPeriod(now)` 的日界线、`isDueAt(now, hhmm)` 的到点判断改用 `lib/time.ts` 的 `APP_TZ` 版本；来源页提示文案从“服务器本地时区”改为业务时区。

### D7 去重键带来源配置
- `GroupMessage.sourceConfigId BigInt?`；唯一键 `([sourceConfigId, externalId])` 替换 `([source, externalId])`（NULL 互不相等：手动导入不受影响；旧行 `sourceConfigId` 为空，不做回填——无法事后判断出自哪个 bot）。
- webhook 写入 `sourceConfigId = cfg.id`；`telegram-bot-source.fetch` 按 `sourceConfigId` 过滤（来源未限定 `chatId` 时即该 bot 的全部消息）。

### D8 webhook 注销与连接检查
- 删除来源：先用该来源自己的 token 调 `deleteWebhook`（best-effort：Telegram 401 / 网络错误不阻断本地删除，响应里如实报告），再删行。
- 新增 `POST /api/group-report/sources/[id]/check`：返回 `getWebhookInfo`（是否有 webhook、待投递数、最近错误）与池子统计。Telegram 调用沿用 `register-webhook` 的直连方式（防火墙禁止 import `telegram/client`）。

### D9 采集健康度与隐私模式
- 来源页每个来源显示：最后收到消息时间、消息总数、其中“普通消息”数。
- 普通消息 = 不是以 `/` 开头的命令、不是对 bot 的回复、不含 @ 提及。隐私模式开着时 bot 只收得到这三类（Telegram FAQ），于是：
  - 已注册满 1 小时、有消息、普通消息为 0 → 提示「当前只能收到 @bot 与回复 bot 的消息」+ `/setprivacy` 后踢出重进 + 手动导入入口。
  - 已注册满 1 小时、一条消息都没有 → 提示检查 bot 是否在群里 / webhook 是否可达 + 连接检查按钮 + 手动导入入口。
- 前置条件文案补全：入群前 `/setprivacy`（或踢出重进）、管理员备选（官方 FAQ：管理员 bot 收全部消息，但授予了只读凭据不需要的权限，不作默认）、读不到历史消息。

### D10 语料清洗（design v2.2 Phase 1）
- `lib/group-report/context-builder.ts` 新增纯函数 `excludeReason(msg)`：`link_only`（去掉 URL 与 @ 提及后为空）、`ad`（命中广告词表）、`meaningless`（去掉标点、符号、emoji、空白后没有任何字母 / 数字 / 汉字）。阈值与词表是常量，词表可用 `REPORT_NOISE_KEYWORDS` 覆盖；不做规则引擎、不做配置 UI。
- `buildGroupReportContext` 读时过滤：被排除的消息不进 transcript，`GroupMessage` 不加列、不改写、不删除；入库路径（webhook、手动导入）零改动。
- 排除结果记在报告上：`GroupReport.excludedJson Json?` = `[{ id, reason }]`，分析时写入；详情页显示「已排除 N 条（链接 a · 广告 b · 无意义 c）」可展开。理由：排除是（消息 × 规则）的函数，规则要调参，标记落在消息行上会随规则变化过期。
- 自动出报的 `MIN_MESSAGES` 按清洗后的条数计；清洗后为空 → 明确的失败原因「清洗后没有可用消息」。
- 校准：用真实样本（本地 `docs/群组记录/`，不进 git）离线跑规则，只输出计数。

### D11 人工确认可编辑
- `PATCH /api/group-report/runs/[id]`，`{ captionDoc }`：`DRAFT_READY` / `IMAGE_READY` / `FAILED(POST_*)` 可改；沿用 `draft-constraints` 的校验（节点子集、≤1024），失败 400 可读原因；成功只替换 `draftJson.captionDoc`（转帖仍然原样发布操作者确认的内容）。
- 详情页文案区改为可编辑（富文本子集），保存按钮。
- 新生成的文案末行 `主题：` 取 `draft.topics`（话题标签），不再是美术方向的 `draft.theme`；已存的 `captionDoc` 不动。

### D12 自动出报确认开关 + 自动重试一次
- `SourceConfig.autoPublish Boolean @default(false)`：关 → 自动流程跑完分析与生图停在 `IMAGE_READY`，由人点 ③；开 → 与现状一致。
- 自动流程里分析 / 生图因临时错误（超时、网络、5xx）失败 → 同一步立即重试一次；配置缺失、响应结构错误、校验失败不重试。重试记在 `errorMessage` 里。

### D13 取数上限
- `telegram-bot-source.fetch`：最多取最近 5000 条原始消息，清洗后超过 2000 条则只保留最近 2000 条，并在上下文开头注明「共 N 条，仅统计最近 2000 条」。

## 3. 兼容性

- enum 只加不删（`UNSCHEDULE`）。迁移带数据（D2）。单消息帖的发布 / 撤回 / 原地更新行为不变（数组里恰有一个元素）。
- 新端点：`DELETE /api/posts/[id]/schedule`、`PATCH /api/group-report/runs/[id]`、`POST /api/group-report/sources/[id]/check`，都在已鉴权路径下，不进 `proxy.ts` 公开列表。
