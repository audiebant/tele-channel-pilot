# eval-fixes - Task List

每个主任务一个 commit（feature 分支 → fast-forward 合并 `main` → push），提交前过 token 守卫。涉及 `components/EditClient.tsx` 的改动提交前跑一次真实浏览器验证（临时草稿，脚本拒绝点击会写频道的按钮）。任何真实写频道的验证（相册发布 / 撤回 / 原地更新）都要用户当场点头，未点头的只在单测与 mock 层验证。

## Implementation Tasks

- [x] 1. **文档同步：design.md v2.2**
    - [x] 1.1. 把只存在于设计副本里的两条需求并回 `docs/specs/group-report/design.md`（语料清洗、隐私模式前置条件），修订记录写明来源与本设计（D10）对 `excludedReason` 落点的调整
        - *Goal*: 仓库的权威版不再漏需求
        - *Details*: 仅文档；`KICKOFF.md` 不动
        - *Requirements*: 群报 9、10
- [x] 2. **业务时区基础（`lib/time.ts`）**
    - [x] 2.1. `APP_TZ`、`zonedParts`、`zonedWallToUtc`、`formatInAppZ` + 固定时钟单测；`.env.example` / README 写明
        - *Goal*: 服务器时区不再参与任何判断
        - *Details*: 纯函数，无依赖
        - *Requirements*: 群报 6
- [x] 3. **状态闸门**
    - [x] 3.1. publish / schedule 路由按状态放行，409 可读原因；`RETRY` / `PUBLISH` 由发之前的状态决定
    - [x] 3.2. `EditClient`：`PUBLISHED` 不渲染发布 / 排期，`SENDING` 禁用
        - *Goal*: 堵住重复发帖与重复排期
        - *Details*: 路由单测 + 真实浏览器验证
        - *Requirements*: 图文 1
- [x] 4. **相册消息 id 数组**
    - [x] 4.1. schema 迁移（加数组列、回填、删旧列）与 `publishPost` / `settlePublish` 写回数组
    - [x] 4.2. 撤回逐条删除并记历史（含失败）；相册原地更新逐条 `editMessageMedia`
    - [x] 4.3. 导入、历史页、e2e 脚本改读数组
        - *Goal*: 一条帖子 = N 条消息不再是一个特殊情况
        - *Details*: 迁移用 `prisma migrate diff` 生成 SQL；单测 mock `tgJson`
        - *Requirements*: 图文 2
- [x] 5. **排期可用性**
    - [x] 5.1. 回显转浏览器本地墙钟；列表新增“排期”列
    - [x] 5.2. `DELETE /api/posts/[id]/schedule`（取消排期）+ `UNSCHEDULE` 枚举 + 编辑器按钮 + 历史标签
        - *Goal*: 排期时间看得对、取消得了
        - *Requirements*: 图文 3
- [x] 6. **超限保护补全 + `MESSAGE_TOO_LONG`**
    - [x] 6.1. 四个按钮共用 `overLimit` 原因；schedule 路由落库前校验
    - [x] 6.2. `errors.ts` 识别 `MESSAGE_TOO_LONG`
        - *Requirements*: 图文 4
- [x] 7. **上传校验对齐 Telegram**
    - [x] 7.1. 服务端：JPEG / PNG / WebP ≤10MB，视频 ≤50MB；客户端预检
        - *Requirements*: 图文 5
- [x] 8. **群报：业务时区落地 + 取数上限**
    - [x] 8.1. `dailyPeriod` / `isDueAt` 改 `APP_TZ`；来源页提示文案
    - [x] 8.2. `telegram-bot-source.fetch` 上限与截断说明
        - *Requirements*: 群报 6、13
- [x] 9. **群报：去重键带来源配置**
    - [x] 9.1. `GroupMessage.sourceConfigId` + 新唯一键（迁移）；webhook 写入；fetch 按来源过滤
        - *Requirements*: 群报 7
- [x] 10. **群报：webhook 注销、连接检查、采集健康度**
    - [x] 10.1. 删除来源时 `deleteWebhook`（best-effort）；`POST /sources/[id]/check`（`getWebhookInfo` + 池子统计）
    - [x] 10.2. 来源页：完整前置条件文案、最后收到消息时间、隐私模式指纹提示、手动导入入口
        - *Requirements*: 群报 8、9
- [ ] 11. **群报：语料清洗**
    - [x] 11.1. `excludeReason` 纯函数 + 读时过滤 + `excludedJson` 记录（迁移）+ `MIN_MESSAGES` 按清洗后计
    - [ ] 11.2. 详情页显示排除统计；用本地真实样本离线校准（只输出计数）
        - *Status（2026-12-18）*: 详情页统计已上线；离线校准未做——本地没有真实样本（`docs/群组记录/` 只有一份教程 PDF）。脚本已备好：`node --no-warnings scripts/corpus-cleaning-report.mjs <导出.json>`，拿到真实导出后跑一遍、按计数调 `REPORT_NOISE_KEYWORDS` 即可勾掉。
        - *Requirements*: 群报 10
- [x] 12. **群报：人工确认可编辑**
    - [x] 12.1. `PATCH /api/group-report/runs/[id]`（captionDoc，校验沿用）；详情页可编辑
    - [x] 12.2. 新文案末行 `主题：` 取 `topics`
        - *Requirements*: 群报 11
- [x] 13. **群报：自动出报确认开关 + 自动重试一次**
    - [x] 13.1. `SourceConfig.autoPublish`（默认关）；驱动停在 `IMAGE_READY`
    - [x] 13.2. 临时错误自动重试一次
        - *Requirements*: 群报 12
- [x] 14. **收尾**
    - [x] 14.1. `CLAUDE.md` 不变量与坑点更新；全部检查（typecheck / lint / test / 防火墙 grep / 生产构建）
        - *Requirements*: 全部

## Task Dependencies

- Task 2 先于 Task 5、8（都用 `lib/time.ts`）
- Task 3 先于 Task 5、6（都改 `EditClient` 的动作区）
- Task 4 先于 Task 6（原地更新路径被数组改动过）
- Task 9 先于 Task 10、11（都按 `sourceConfigId` 查池子）
- Task 11 先于 Task 13（`MIN_MESSAGES` 的口径先定）

## Estimated Timeline

- 文档 + 时区基础：0.5 天
- 图文线（Task 3–7）：1.5 天
- 群报线（Task 8–13）：2 天
- 收尾：0.5 天
- **合计：约 4.5 天**
