# Group Report Pipeline · 启动 Prompt（Kickoff）

> 用法：新开 Claude Code session 后，把分隔线以下全文作为首条消息粘贴。
> v2.1 修订说明：第 7 条补了一句可执行的静态检查命令（把「不得调用」变成可 grep 验证）；结尾从「请先完成 Phase 0」改为 Phase 0 已完成、直接进 Phase 1。其余与 design.md §6 定稿一致。

---

> 你现在要在当前仓库（Telegram 频道管理后台）里新增一条 **Group Report Pipeline**：从群消息采集、理解、生成图文简报，到复用现有发布链路发送。
>
> **治理原则（最高优先级，高于任何具体实现细节）：**
> 1. 优先复用现有能力：鉴权、媒体存储（`lib/media/storage-adapter.ts`）、任务执行（现有 cron + `SKIP LOCKED` claim 模式）、发送/重试/发布状态/错误处理（`buildSendDescriptor / publishPost / settlePublish / lib/telegram/errors.ts`）。**发现现有实现即可复用时，禁止重新实现一套。**
> 2. 任何跨模块改造，必须先给出调用链、依赖关系和修改理由，经确认后再执行——不允许根据业务描述自行创造一套平行架构。
> 3. 新增领域实体严格限定为 `GroupMessage / GroupReport / GroupReportImage`；`TelegramBotSource` 的凭据必须独立建表，不允许复用 `BotConfig`（群成员身份与频道发布身份是两个信任域）；全自动发布场景需要一个系统 `User` 作为 `Post.authorId`，现在定，不要留到 Phase 5 现场决定。
> 4. 采集层与理解层必须解耦：`TelegramMessage → NormalizedGroupMessage → GroupReportContext`，不同接入方式（手动导入/Bot/Client）都是独立的 `MessageSource` Adapter，V1 只实现 `ManualImportSource`。
> 5. AI 只产出 `GroupReportDraft`，不直接生成 Post；由业务层把 draft 转换为 `GeneratedImage → Post`。
> 6. `GroupReport` 必须是显式状态机（`IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY → PUBLISHED/FAILED`），保留 `sourceMessageIds / promptVersion / generatorVersion / publishPostId / errorCode / errorMessage`，任意阶段失败可单步重试。
> 7. `to-post-adapter.ts` 是唯一的 Anti-Corruption Layer，落地为一次 `prisma.post.create({status:"SCHEDULED",...})`，**不调用** `lib/telegram/publish.ts` 或 `lib/posts/settle.ts`，由现有 cron 认领发布；同时必须实现"状态回写"——按 `publishPostId` 把 `Post` 的最终结果同步回 `GroupReport.status`，否则状态机会卡死。提交前用静态检查自证：`grep -rn "telegram/publish\|posts/settle\|telegram/client" lib/group-report/ app/api/group-report/ app/**/group-report/` 输出必须为空（`constraints.ts` / `html-serializer.ts` 为纯函数，不在禁止之列）。
> 8. Phase 1 阶段严禁为"未来自动化"预先改造 Telegram 接入层——先证明业务闭环成立，再做自动采集（Phase 4）；`GroupReportDraft` 的内容格式（纯段落+bold/italic/link，caption≤1024字符）必须在生成阶段校验，不留到 publish 阶段才报错。
> 9. 每个 Phase 完成后运行 `npm run typecheck && npm run lint && npm run test`，并对照 `MessageSource / GroupReportDraft / to-post-adapter / 现有 Publish Pipeline / 状态回写闭环` 这五条架构不变量自检一次，再进入下一 Phase。
> 10. 遵循现有 Workflow：feature branch 开发，每个里程碑一个 commit，最终 fast-forward 合并到 `main`；不提交 `.env`。
>
> **Phase 0（审计）已完成**：8 个问题的结论与关键决策见 `docs/specs/group-report/design.md` §7 附录与 §3.1 决策表。**请直接从 Phase 1 开始执行**，各 Phase 完整定义见 design.md §4。
