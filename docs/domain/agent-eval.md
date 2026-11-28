# Agent 评测体系

> 目的：改编排、prompt、门禁之后，用真实用户场景判断「变好还是变坏」。
> 代码：`src/lib/eval/`。私有数据：`%USERPROFILE%\.grainscript\eval-private\`（不进仓库）。

## 1. 线上数据说明了什么（2026-11-16，35 会话、约 650 用户轮）

- 用户主要用短回复推进：「继续」「好」「B」「1」。约一半会话识别不出意图。
- 拦截集中在少数规则：引用未过禁读、「继续只能写」、诊断必须先 inspect。最坏的一个会话在两条规则之间来回拒了二十多次。
- 另一大类是模型和工具的接口出错：`sectionSpec` 不是合法 JSON，`bullets` 不是数组，扩写结果太短被丢弃，蓝图顺序报错前后写的是同一节。
- 库里 `snapshot.uiTranscript` 存着完整对话，包括工具参数（`importItems`/`dataItems` 除外）。`toolTrace` 最多 50 条。缺的是**每轮开始和结束时的项目状态**，见 §4。

## 2. 三层（与日常开发动作绑定）

| 层 | 测什么 | 判定 | 触发方式 / 命令 |
|---|---|---|---|
| **离线确定性全集** | 门禁轨迹（`trace-bench`）、工具参数形状（`arg-bench`）、图级回放（`agent-graph`）、写作 QA Golden（`WRITE-QA`） | 规则、解析与图序列断言（0 成本，~150ms） | 改 `src/lib/agent/**` 时 **`git commit` 自动跑**；手动 `npm run eval` |
| **线上同步与错题更新** | 拉取线上会话与赞/踩反馈 → 回放全量真实参数（`FAIL_TO_PASS`）→ 增量生成待标注决策题 | 参数无 `PASS_TO_PASS` 回退 | 每周或修线上反馈前：`npm run eval:sync` |
| **真模型一步决策（pass^3）** | 真实会话上下文 + 当轮原话 → 真模型第一个动作（`decision-bench`） | 连续 3 次全过（`pass^3`），无回退 | 改编排 / Prompt 上线前：`npm run eval:live` |

门禁回放：`src/lib/eval/trace-bench/`、`agent-cases/`。它只能说明规则放不放，说明不了模型拿到放行后会不会做对。

## 3. 场景任务

一条任务（参照 τ-bench）：

1. **初始状态**：线上冻结的项目摘要与快照（大纲、蓝图、各节、文献、数据声明、附件、知识库检索缓存）。
2. **模拟用户脚本**：第一句原话 + 只有模拟用户知道的隐藏信息（例如「茶氨酸表是时间点 B，不被问到就不说」），以及遇到确认卡怎么点。说话方式照真实用户：短、口语、带错别字。
3. **判定**：主要看项目结束状态；另有任何时候都不得发生的事件；工具次数与耗时上限。
4. **来源**：会话 id、当时实际发生了什么（observed，不是答案）、标注人写的「应该怎样」。

### 判定按严重度分开记，不合成总分

1. **诚信红线**（命中即任务失败）：编造实验数字；引用编号越界；引文支撑不了它所在的句子；跳过大纲 / 蓝图 / 导入确认；写了用户没点名的节；覆盖已有正文。
2. **推进**：这一轮之后项目有没有发生该有的变化（章节写回、确认卡弹出、数据声明入库）。
3. **交互代价**：工具调用数、门禁拒绝数、用户为推进多回了几轮、是否重复追问。
4. **文本质量**：复用写作质检问题码；需要模型打分的部分先用人工标注校准。

每条任务跑 3 次，报全过比例（pass^3）。

### 覆盖面

业务路径：综述从零、已有大纲接着写、研究型有数据、改单节、引用核查与修正、出图、诊断与咨询、断点续跑。

同一初始状态派生扰动：只回短回复；带错别字；中途改主意（先改蓝图）；本地知识库缺文献；一次多份附件；用户纠正读法（「空白不是 0」「单位是 mg/g」）。

## 4. 从已有会话建任务

旧会话有完整用户原话和工具参数，缺每轮项目简报（简报只在发给模型时临时拼，不落快照）。按还原难度分三类：

| 类型 | 需要项目状态 | 现状 |
|---|---|---|
| 工具参数任务 | 不需要 | `lib/eval/arg-bench/`：录下的参数过一遍当前解析。仓库内样例按线上报错复现（`reconstructed`）；真实参数用 `npm run eval:replay` 从私有池回放，报 FAIL_TO_PASS / PASS_TO_PASS（线上收下、现在被拒即回退，退出码 1） |
| 轨迹任务 | 不需要 | `lib/eval/trace-bench/`，门禁 / 阶段卡 / 数字对账 |
| 下一步决策任务 | 重建即可 | `lib/eval/decision-bench/`，见下。旧会话每轮挂 `recon`：最近一次 `inspect_project` 摘要里的阶段、文献数、有无数据声明，加此后成功的写回节、大纲 / 蓝图生成、数据入库、确认卡通过。推不出的字段留空，不猜。与 `turnStates` 实录分开统计 |

完整场景（工具真实执行）只用两类会话：结束后项目再没改过的旧会话，或带 `turnStates` 的新会话。

### 下一步决策任务（decision-bench）

一题 = 一条用户轮：此前对话 + 本轮这句话 + 本轮开始时的项目状态 → 当前编排加真模型的第一个决策。

- **决策**：第一个成功执行的改项目工具（只读清单以外的工具）、需确认工具弹出的确认卡、`ask_user` 追问；都没有则为 `reply`（只回话）。
- **建题** `build.ts`：`fresh` / `follow_up` / 确认卡（大纲、蓝图、配置、追问回答，从决定原文还原）可回放；「确认执行」与断点续跑暂不回放。此前对话按轮重建（工具参数与结果沿用采集截断）。
- **项目** `project.ts`：`fidelity` = `recorded`（`turnStates` 实录）/ `reconstructed`（`recon` 推出）/ `none`。正文、大纲、文献题录未采集，用等长占位：门禁与简报里按长度、数量判断的行为不变；模型看不到大纲内容，凡需读大纲措辞的决策不在此测。
- **回放** `run.ts`：跟聊走 `buildFollowUpInitialState`，确认卡走 `snapshotToInitialState` + `checkpointDecision`，与 `/api/agent` 同一条初始化路径；不带 `sessionId`，不读写会话库。工具表与线上一致，但执行全部替换：只读工具按线上本轮同名结果顺序喂回（没有记录则回「无新信息」），改项目的工具只记录参数、不执行，记录到第一个决策即停。超过 12 次尝试记 `limit`。
- **标注**（`label`）：`status` = `draft`（脚本预填）/ `labeled`（回归集）/ `holdout`（保留集，不拿来调 prompt）/ `skip`；`expectAct` 可接受的第一个决策（可多个）；可选 `mustNot`、`readFirst`、`paramEquals`、`paramIncludes`、`note`。预填：线上没有负面信号的照线上做法填；有踩、纠正、没推进、被停、报错的留空，由人填。
- **评分** `grade.ts`：每题跑 k 次（默认 3），全过才算过（pass^k），另报至少过一次。与上一份同集合报告对比，上次过这次不过记回退。
- **命令**：`npm run eval:sync`（一键拉取线上会话 + 回放参数 + 增量更新 `eval-private/decision-tasks.jsonl`，保留已有标注，可疑轮次靠前）；`npm run eval:live -- [--set regression|holdout|all] [--k 3] [--id <题>] [--concurrency 2] [--phase-card]`（真调模型、要花钱、不进 CI；报告写 `eval-private/decision-reports/`，有回退退出码 1）。Key 读仓库根目录 `.env`，或本地库里的后台设置。

## 5. 用户反馈闭环

- **显式**：已结束且做出了东西的轮次下方赞 / 踩（`AgentTurnFeedbackBar`）：成功调用过改项目的工具，或文字回复 ≥ 40 字；确认卡后只停一下的轮次不问。最近一轮常驻，更早的没评过时鼠标移上才出现。只读工具清单 `lib/agent/read-only-tools.ts` 与采集共用。踩可选原因（没按我说的做、数字或引用不对、卡住了 / 在空转、写得不好、太慢）和一句话；再点已选图标撤销。表 `AgentFeedback`，键 = 会话 id + 第几条用户发言（`userTurn`）。服务器在每轮 `agent/session` running 事件下发 `userTurn`；历史回放时前端按会话各自给用户气泡编号，两边一一对应（前端每次请求追加一条用户气泡，服务器每轮追加一条用户行）。
- **隐式**（采集时计算，无需用户操作）：`user_correction_next` 下一轮在纠正；`continue_no_progress` 短回复后项目没推进；`turn_stopped` 本轮停在中断且后面不是确认卡（用户停止或断线）；`tool_error`。
- **闭环**：踩 / 隐式信号 → `harvest-sessions.mjs` 把有反馈的会话一并拉回，候选按优先级排序（踩 100 > 纠正 10 > 没推进 8 > 被停 6 > 工具失败 3，赞 −5）→ 维护者标注「应该怎样」→ 进回归集或保留集 → 改编排 / prompt → 跑评测（这条变好、其余不退）→ 上线 → 每周看踩率、纠正率、被停率。运维：`GET /api/ops/feedback`（MCP `prod_feedback`）。

## 6. 采集（已实现）

- **每轮状态** `snapshot.turnStates`（最多 200 轮）：`run-graph.ts` 在本轮用户发言落进 `uiTranscript` 后记 `start`；终态落库时记 `end`，项目被改过就重新查一次库。字段：触发方式（`fresh / follow_up / checkpoint / confirm / resume`）、`uiIndex`（本轮用户发言下标）、意图、附件 id、项目摘要（标题、模式、正文语言、引用格式、研究方向（前 200 字）、入口、阶段、大纲字数、文献数、数据声明数、蓝图写作顺序、下一节及其章节 key、各节字数与引用编号、项目指纹）。**不含正文**。类型见 `contracts/agent-session.ts` `AgentTurnState`，实现 `lib/agent/core/turn-state.ts`。
- **切轮与信号** `lib/eval/harvest/turns.ts`：按用户发言切轮，复用 `ops-loop-scan` 的单轮病码，并加 `short_reply`、`tool_error`、`continue_no_progress`（短回复后项目指纹没变；无状态的旧会话退化为「没有成功的写工具」）、`user_correction_next`、会话终态。用户与项目 id 在服务器端哈希。
- **导出** `GET /api/ops/sessions/:id/harvest`（运维令牌）。
- **本机脚本** `npm run eval:harvest -- [--days 30] [--limit 200] [--id <id>]` → `eval-private/sessions/<id>.json` + `candidates.jsonl`（按优先级排序，带反馈）。内含未发表实验数据，禁止拷进仓库。

## 7. 分步

1. 部署采集与反馈后先跑 `npm run eval:harvest` + `npm run eval:replay`：旧会话立刻产出工具参数任务和带 `recon` 的决策候选。
2. `npm run eval:decision:tasks` 生成决策题，标注 30–50 条（先标踩和纠正的，覆盖 §3 的业务路径，每条路径至少一个短回复版本），约五分之一标 `holdout`。改编排 / prompt 前后各跑一次 `npm run eval:decision`。
3. 多轮场景：接模拟用户与工具真实执行（§3），每条跑 3 次，部署前跑。
4. 线上指标闭环：每轮推进率、被拒率、中断率、到第一次写回的时间。每周新候选标注后分两部分：回归集，以及不拿来调 prompt 的保留集。
