# Football Team Stats

**PS：本项目已上线，查看具体效果可访问https://football.flipperusc.work/**

足球队赛季数据统计系统。系统用于维护球员名单、赛季、队内赛/队外赛比赛日、AI 赛后文本解析、人工确认入库，以及按数据库事件重新计算赛季榜单。

> **从空机器启动、生产部署、迁移和故障排查请先看 [项目架构与启动指南](docs/项目架构与启动指南.md)。** 本 README 保持简短的项目入口；不要将真实数据库密码、API Key 或会话令牌写入仓库。

## 技术栈

- Next.js App Router + React + TypeScript
- Ant Design
- PostgreSQL + Prisma
- Zod
- DeepSeek API 服务端解析
- Vitest

## 本地启动

1. 安装依赖（需要 Node.js 20.9 或更新版本）

```bash
corepack prepare pnpm@9.12.3 --activate
corepack pnpm install --frozen-lockfile
corepack pnpm prisma:generate
```

2. 配置环境变量

复制 `.env.example` 为 `.env`，填写自己的数据库地址、管理员凭据和 DeepSeek Key（下列均为占位符）：

```bash
DATABASE_URL="postgresql://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:5432/football_team?schema=public"
DEEPSEEK_API_KEY="<DEEPSEEK_API_KEY_OR_EMPTY>"
DEEPSEEK_MODEL="deepseek-v4-flash"
DEEPSEEK_ATTEMPT_TIMEOUT_MS="45000"
DEEPSEEK_MAX_TOKENS="4096"
ADMIN_USERNAME="<ADMIN_USERNAME>"
ADMIN_PASSWORD="<ADMIN_PASSWORD>"
ADMIN_SESSION_TOKEN="<LONG_RANDOM_SESSION_TOKEN>"
UPLOAD_DIR="<OPTIONAL_PERSISTENT_UPLOAD_DIRECTORY>"
```

`DEEPSEEK_API_KEY` 只能放在服务端环境变量里，前端不会直接调用 DeepSeek。
`UPLOAD_DIR` 可选；生产环境建议设置为持久目录，例如 `/var/www/football-team-stats/uploads`，并确保运行 Next.js 的用户有读写权限。

3. 初始化数据库

```bash
corepack pnpm prisma migrate deploy
```

4. 启动开发服务器

```bash
corepack pnpm dev
```

默认访问 `http://localhost:3000`。

## 数据模型

Prisma schema 位于 `prisma/schema.prisma`，完整迁移历史位于 `prisma/migrations/`；其中 `20260804000000_player_identity_uniqueness/` 为球员名称与别名唯一性迁移。

核心模型包括：

- `Player` / `PlayerAlias`
- `Season`
- `MatchDay`（通过 `internalFormat` 区分三队/四队）
- `TeamAssignment`
- `InternalGame`
- `GoalEvent`
- `TeamMatchdayResult`
- `PlayerMatchdayPoint`
- `Award`
- `MatchParseResult`

统计结果不写死在前端，榜单通过 `TeamAssignment`、`InternalGame`、`GoalEvent`、`PlayerMatchdayPoint`、`Award` 重新计算。

## 主要流程

1. 在“赛季管理”创建一个赛季，例如 7 月 1 日到 10 月 1 日。
2. 在“球员管理”创建球员，并维护别名、简称、错别字候选。
3. 在“队内赛录入”录入红队、蓝队、白队阵容和赛后文本；四队比赛使用独立的“队内四队录入”，阵容为红、绿、蓝、白。
4. 点击“保存并解析”，服务端调用 DeepSeek 解析 JSON。
5. 在“AI 解析确认”页面检查比分、进球、助攻、球员匹配、低置信度和 `uncertainItems`。
6. 在表格中修改事件类型、得分队和球员，或把原文名字保存为球员别名。
7. 点击“确认入库”，后端事务写入正式比赛数据。
8. 在“榜单”查看射手榜、助攻榜、出勤榜、队内积分榜、门将榜和场均榜；门将榜按队内积分统计当前位置为“门将”的球员。
9. 场均榜要求对应范围出勤不少于 3 次；总场均用总出勤，队内场均用队内出勤，未达标球员仅在榜单中隐藏，个人统计中的场均值不变。
10. 在球员详情页查看单人赛季数据和比赛记录。

## 管理员如何使用后台

在首页点「后台」登录。日常从「控制台」进入，先查看「全队待处理」。赛季、赛制、日期、状态和页码保留在当前页面地址里，可直接收藏常用筛选。

| 想做什么 | 操作与注意事项 |
| --- | --- |
| 赛前先登记阵容 | 选三队、四队或队外赛，填赛季和日期，核对名单后点「保存草稿」。赛后文本可以先留空。草稿保存已选阵容和比赛信息，名单识别框里的原始文字和图片不会随草稿保存。 |
| 赛后接着录入 | 在「待解析」点「继续录入」，补齐赛后文本再解析。「待确认」可以直接核对比分和事件。「解析失败」先检查录入，重试时沿用原比赛。草稿和未确认比赛不计入榜单。 |
| 更正已入库的比赛 | 从控制台点「修改」。需要重新解析时先点「返回修改」。重新确认会在同一事务中替换原有阵容和比赛事件，避免重复计分。若提示其他人已更新，先保留自己的修改内容，再打开最新比赛核对。 |
| 批量增加球员 | 在「球员管理」点「批量录入」，每行一人。先识别再逐行核对，已占用的姓名和别名、空白及重复行会跳过。改动名单原文后需重新识别或恢复原名单。提交时新增的冲突会列出具体姓名和原因。 |
| 维护球员资料 | 可按姓名、别名、印名、号码、状态或位置查找。若保存时发现版本变化，可对照新旧值再选「保留我的编辑」或「使用最新资料」。保留时仅合并自己修改的字段，需要核对后再保存。已有比赛或人工记录的球员离队时可设为停用。 |
| 人工校正统计 | 在球员行点「手动加减」，选择赛季和指标。核对当前值、调整后数值及历史记录，填原因再保存。若其他管理员先改了数值，输入会保留，核对新预览后再提交。 |
| 查询历史榜单 | 先选赛季和榜单，再按姓名或号码查人。筛选保留原名次。手机和平板上的「总数据」和「门将榜」可点球员行末的箭头展开其他指标。场均进球按总出勤、队内场均积分按队内出勤判断资格，均须至少 3 场且指标为正。从榜单进入球员详情会保留赛季。 |
| 维护赛季 | 在「赛季管理」可按名称或状态筛选，通过场次查看该赛季的比赛。赛季完结选「标记为已结束」。删除赛季会一并删除比赛日和人工调整，请核对数量。 |
| 上传球队照片 | 在「球队风采」点「新增照片」。选择 JPG、PNG、WEBP 或 GIF 后可以预览、选择比例、缩放、拖动调整构图。点「保存照片」才上传，大图自动分片，不设单张文件的 MB 上限。恢复原图可保留原始文件和动画，裁剪后仅上传裁剪出的静态图片。 |
| 设置首页封面 | 在「球队风采」的「首页封面」中，从展示中的照片选一张，或单独上传并预览电脑和手机上的效果。单独上传的封面不会进入相册。选择「恢复自动」后使用首张可展示的照片。指定的相册照片被隐藏、删除或加载失败时，首页自动回退。 |
| 更新球队照片 | 修改文案、排序或前台展示状态后，可单张保存、撤销或「保存全部」。批量保存中任一照片发生冲突，整批都不会写入。先核对最新内容，再决定要保留的修改。离开页面前保存仍需要的草稿。 |

## 队员如何使用前台

| 想做什么 | 入口与规则 |
| --- | --- |
| 手机查榜 | 在首页选「队内赛」，直接切换积分、射手、助攻。点「更多」查看出勤、门将、最佳后卫、场均积分和场均进球。点「规则」定位当前榜的统计口径。刷新后仍显示选中的赛季和榜单。 |
| 找队友 | 可按姓名、球衣印名、号码或位置查找。输入 `7` 会优先显示 7 号，再显示 17 号等相关结果。输入 `#7` 或 `7号` 只查 7 号，同号球员分别显示。「球员阵容」默认列出活跃球员，可按位置筛选或切到「全部」找停用球员。 |
| 看球员档案 | 点球员可查看赛季总进球、总助攻、总出勤和场均进球的名次。名次与各榜排序一致，场均出勤未达门槛会显示原因。切换队内、队外只影响「赛季表现」。「最近动态」展示最近 12 组变动，展开可查看明细或打开对应战报。人工调整单独列出。从首页打开档案后，按浏览器返回键可回到原榜单。 |
| 分享榜单或球员 | 点榜单「规则」旁或档案右上角的分享按钮。接收者能打开同一赛季、同一榜单或指定球员。浏览器不支持系统分享时会尝试复制链接，复制受限时可手动选择链接。 |
| 设置球衣 | 在后台「球员管理」新增或编辑球员时填写号码和球衣印名。印名保留大小写和标点，留空沿用球员姓名。勾选「背面只印号码」可隐藏印名。印名不参与比赛名单识别，也不会改动球员姓名或别名。 |
| 查看球衣 | 点球衣切换正反面。有号码时默认展示背面，未填号码时默认展示正面，背面以姓名首字代替号码。 |
| 回看赛季比赛 | 手机首页可直达最新战报或最近比赛。有多场已确认比赛时，点「最近比赛」旁的「全部」按队内赛、队外赛筛选。队外赛显示进球和出勤。有小节记录的已确认队内赛可打开战报。名次未确认时显示「待核对」。从前台打开战报后，点「返回球队首页」回到原赛季和榜单的最近比赛区。 |
| 保存赛后战报 | 点「生成海报」可在「新版海报 · 竖版」和「经典战报 · 横版」之间切换，两版都能放大查看和保存 PNG。竖版通常为 1080 × 1440，长内容自动加高。横版保留各节比分、进球、助攻、乌龙和积分，也可用「下载高清图片」一键保存。 |
| 找球队照片 | 在「球队风采」点「查看全部」或末张的「+N」。全屏下左右滑动或按方向键切图，放大后可平移。保存的是当前原图，浏览器限制下载时可打开原图长按保存。 |
| 看往届荣誉 | 在手机菜单或桌面导航打开「荣誉殿堂」。仅收录管理员标记为已结束的赛季。六项荣誉均按队内成绩评选，最高值相同则并列，未取得正成绩则暂缺。门将按当前登记位置评选。更正比赛或赛季数据后刷新即可重算。 |

详细口径与验收样例见[前台升级 PRD](tasks/prd-public-matchday-experience.md)。

## 比赛统计规则

队内赛制：

- 三队：红、蓝、白，6 节双循环，名次基础积分 3/2/1。
- 四队：红、绿、蓝、白，6 节单循环，名次基础积分 4/3/2/1。
- 四队比赛仍计入现有队内进球、助攻、出勤、积分和总数据榜单。

队内赛特殊事件：

- 临时代打进球或助攻，选择本节实际得分队；入库前会集中弹出二次确认。
- 乌龙球选择「乌龙球」及受益队，系统清空助攻；不计任何人的个人进球或助攻。
- 当天名单中的临时未到场者仍获得出勤和原队排名积分。代打者的出勤只算一次，基础积分也按原队计算。
- 取消确认保留表单且不修改正式数据；修改事件后须重新确认。得分队不明确时可在弹窗中补选。
- 战报和球员记录保留代打、乌龙标记；重新入库替换旧事件，不重复累计。

试训与计分资格：

- 分队识别未匹配或模糊匹配的名字列入“试训待确认”；管理员可确认试训身份，或匹配正式球员。试训区仅展示姓名及进球、助攻、乌龙对应节次。
- 试训人员不进入正式赛季榜单，但事件比分正常影响团队积分与排名；配合的正式球员进球或助攻正常计算。
- 乌龙球在独立区域录入，无助攻；正式球员详情新增独立乌龙数，普通进球统计不变。
- 正式球员均按当天原队排名正常计分，不再提供本场积分资格开关。“特殊积分与奖项”集中录入奖项和额外加分；保存新别名位于试训球员区域上方。
- 修改已确认比赛的阵容与试训身份先保留为草稿，确认成功后才替换正式记录；重新解析不会清除旧统计。
- 全局正式球员即使未进入当天分队，也可按代打录入进球和助攻。未分队者只计个人事件，不增加出勤或队伍排名积分；保存前仍须确认得分队和代打身份。
- 未识别人员会弹窗提示，可一键加入正式名单、匹配已有正式球员或保留试训。转正只转换当前比赛的事件草稿，确认入库后进入个人统计；其他历史比赛保持原样。加入全局名单立即生效，不自动补入当天分队。

## AI 解析

服务端模块位于 `lib/ai/deepseek.ts`。

解析要求：

- Prompt 会包含球员名单、别名、错别字候选和阵容。
- 返回值必须是 JSON。
- Zod schema 位于 `lib/ai/schemas.ts`。
- DeepSeek 请求显式关闭思考模式，默认 `max_tokens=4096`。
- 单次请求默认等待 45 秒；只对超时、429、5xx、空内容或非法 JSON/schema 最多重试 1 次。
- 低置信度和无法确认的信息进入 `needsReview` 或 `uncertainItems`。
- AI 只负责结构化解析，不负责最终榜单计算。

如果本地没有 `DEEPSEEK_API_KEY`，系统会使用 `lib/ai/local-parser.ts` 的规则解析器，方便完成开发验收流程。正式部署时应配置 DeepSeek Key。
一旦配置了 Key，DeepSeek 超时、鉴权、余额、限流或返回格式错误会以明确的中文错误和错误码返回，不会再静默切换规则解析。

## API

### 公开查询

- `GET /api/public/overview?seasonId=...` 返回选中赛季的公开数据和全队公开照片。比赛按比赛日、确认时间从新到旧排列。`matches[].hasReport` 标明能否打开队内战报，名次需要核对时 `teamResults[].rank` 为 `null`。
- `GET /api/public/matchdays/:id` 返回已确认的战报。可导出的队内赛附带海报名次和单场个人亮点。
- `GET /api/public/honors?seasonId=...` 返回已结束赛季的列表和选中一届的六项荣誉。省略赛季或请求已移除的届次时选最近结束的一届。

### 后台管理

以下接口需要管理员会话。列表和详情接口可以按页面选取精简视图。未指定 `view` 时保留原接口的完整返回结构。

| 用途 | 接口与约定 |
| --- | --- |
| 控制台 | `GET /api/admin/dashboard` 返回球员数、赛季选项和队徽。`GET /api/admin/matchdays` 按 `seasonId`、`date`、`format`、`status`、`page` 分页，每页 8 场，同时返回全队和筛选范围内的状态数量。`status=OPEN` 包括待解析、待确认和解析失败。 |
| 球员 | `GET /api/players` 支持 `?view=roster`。`POST /api/players` 新增球员。`GET`、`PATCH`、`DELETE /api/players/:id` 查询、修改或删除球员。别名通过 `POST /api/players/:id/aliases` 和 `DELETE /api/players/:id/aliases/:aliasId` 管理。 |
| 批量录入 | `POST /api/players/parse` 识别名单。`POST /api/players/bulk?view=summary` 返回新增人数和跳过明细。最终写入以核对后的姓名为准，去掉首尾空白，保留大小写与内部空格。 |
| 赛季 | `GET /api/seasons` 包含比赛和调整计数，`?view=options` 只返回选择赛季所需字段。`POST /api/seasons` 新建。`GET`、`PATCH`、`DELETE /api/seasons/:id` 维护单个赛季。 |
| 比赛录入 | `GET /api/matchdays` 查询列表。`GET /api/matchdays/:id` 支持 `?view=entry` 和 `?view=confirm`。创建用 `POST /api/matchdays`，更新用 `PATCH /api/matchdays/:id`，加 `?view=entry` 时只返回编号和版本。删除用 `DELETE /api/matchdays/:id`。 |
| 解析与确认 | `POST /api/matchdays/:id/parse?view=entry` 成功后返回 `updatedAt` 和 `usedFallback`。若解析失败并写入失败记录，响应头 `X-Match-Day-Version` 带回本次版本。`POST /api/matchdays/:id/confirm` 传入 `Prefer: return=minimal` 后，成功返回 204，二次确认和冲突仍返回原有提示。 |
| 统计与榜单 | `GET /api/stats/season/:seasonId` 及其子路径 `/players`、`/player/:playerId`、`/rankings` 查询赛季统计。控制台射手榜使用 `/players?view=leaders` 读取前 8 人，完整榜单页按赛季读取一次 `/players`，球员详情使用 `/player/:playerId?view=summary`。 |
| 人工调整 | `GET /api/players/:id/stat-adjustments?seasonId=...&view=preview` 获取单人当前统计及调整历史。向同一路径 `POST` 时把预览中的原值作为 `expectedValue` 传入，在事务中重新核对。 |
| 球队照片 | `PATCH /api/team-photos` 接收 `updates` 数组，每项包含 `id`、`version`、`caption`、`sortOrder` 和 `isActive`，全部通过才提交。 |
| 首页封面 | `PATCH /api/team-settings` 同时发送 `coverPhotoId` 和 `coverUrl`，分别对应相册照片 ID 与独立上传的地址。未选的一项传 `null`，两项都传 `null` 恢复自动选择。队徽仍单独更新 `logoUrl`。 |

更新球员或赛季时，`version` 使用读取时的 `updatedAt`。更新、解析和确认比赛使用 `matchDayVersion`。删除操作把版本放到查询参数中，删除赛季还要传入确认过的 `matches` 和 `adjustments` 数量。发生版本冲突后应核对最新数据，避免自动覆盖其他人的编辑。

保存比赛别名和试训转正时，数据库身份触发器要求事务使用 `READ COMMITTED`。这两条路径先锁定对应比赛再核对版本，保证关联写入在同一事务内完成。不涉及别名的比赛确认保留 `SERIALIZABLE`。

## 测试与验证

统计纯函数位于 `lib/stats/calculate.ts`，测试位于 `tests/stats.test.ts`。

```bash
pnpm lint
pnpm exec tsc --noEmit --incremental false
pnpm test
pnpm build
pnpm test:e2e
```

当前已覆盖：

- 单节胜平负积分
- 队内赛小节总积分和排名
- 队伍排名对应个人赛季积分分配
- 额外加分
- 进球、助攻、出勤和场均统计
- 临时代打、乌龙、二次确认凭证失效、取消及重新入库
- 后台比赛分页、草稿恢复、超时重试、赛季日期、球员资料合并、人工调整预览和照片批量保存
- 批量导入的别名归属、并发占用与事务回滚，比赛分节写入与失败回滚，确认入库同时保存新别名
- 公开页的 15 个榜单、赛季切换与浏览器返回、号码搜索、榜单和球员分享、历史比赛筛选、战报两种 PNG、相册原图、已结束赛季的荣誉与历史更正

每轮浏览器测试会在 `.test-state` 下创建独立上传目录，结束后清理本轮原图与缩略图。截图和导出样本保存在 `.test-state/playwright`，下次运行时会更新。

浏览器测试使用隔离数据库，不读取 `.env` 中的业务数据库地址或 DeepSeek Key。默认在 `.test-state/postgres` 启动本地 PostgreSQL（端口 55439）；Windows 默认寻找 PostgreSQL 18 和 Edge，也可用 `PG_BIN` 指定 PostgreSQL 工具目录。其他环境先执行 `pnpm exec playwright install chromium`。

已有测试库时可设置 `E2E_DATABASE_URL`，仅接受本机、名称为 `football_e2e` 或 `football_e2e_*` 的数据库。测试启动时执行迁移，结束后删除本次测试数据；只有脚本自行启动的数据库会自动停止。CI 使用独立 PostgreSQL 服务运行同样的流程。

本机资源不足时，可先执行 `corepack pnpm build`，再设置 `E2E_USE_BUILD=1` 运行端到端测试，复用生产构建减少实时编译开销。该模式在隔离测试中显式转发真实登录响应的 Cookie，以支持本机 HTTP API 请求；应用的生产 Secure Cookie 设置不变。

## 部署注意

- 生产环境必须配置 PostgreSQL `DATABASE_URL`。
- 生产环境应配置 `DEEPSEEK_API_KEY`。
- 建议设置 `DEEPSEEK_ATTEMPT_TIMEOUT_MS="45000"` 和 `DEEPSEEK_MAX_TOKENS="4096"`。
- nginx 反向代理应设置 `proxy_connect_timeout 10s`、`proxy_send_timeout 120s`、`proxy_read_timeout 120s`，确保应用约 90 秒内的重试或中文错误先返回。
- 数据库迁移通过 `corepack pnpm prisma migrate deploy` 执行。
- 独立封面需要应用 `20261231000000_team_cover` 迁移，重新生成 Prisma Client、构建并重启。迁移后默认沿用第一张展示中的照片。
- 名单外代打与试训转正功能需要应用 `20261025000000_off_roster_guests` 迁移，再生成 Prisma Client、构建并重启。迁移增加角色代打标记及身份处理去重记录，不重写旧比赛统计。
- 本次上线须应用全部待执行迁移，包括 `20261019000000_match_event_exceptions`、`20261021000000_trial_players_points` 和 `20261021010000_retire_points_eligibility`，再生成 Prisma Client、构建并重启应用。最后一项迁移恢复曾被取消的正式球员积分，按最后正式确认的加分和已保存奖项计算，不使用编辑草稿。历史进球性质保持不变。
- 四队录入需要应用 `20261205000000_four_team_internal` 迁移。该迁移只新增 `GREEN` 枚举值、`InternalFormat` 类型和 `MatchDay.internalFormat` 字段，历史比赛默认保持三队。
- 不要把 `.env` 提交到仓库。
