# 数据模型（L4）

> 权威定义：`prisma/schema.prisma`。改表后**先迁移再更新本文**。

## 核心实体关系

```text
User 1──* Project 1──* Section
      │           ├──* Reference
      │           ├──* AnalysisResult
      │           ├──* PlagiarismCheck 1──* PlagiarismMatch / RewriteSuggestion
      │           ├──* ReviewCheck     1──* ReviewIssue
      │           ├──* ReferenceSource
      │           ├──* AgentSession (onDelete: SetNull) 1──* AgentFeedback / AgentAttachment (SetNull)
      │           └──* AgentAttachment (onDelete: Cascade)
      ├──* Direction          (@@unique([userId, slug]))
      ├──* PlagiarismCheck    (可选归属 userId, onDelete: SetNull)
      ├──* ReviewCheck        (可选归属 userId, onDelete: SetNull)
      ├──* AiUsageLog         (可选归属 userId, onDelete: SetNull)
      ├──* AgentSession / AgentAttachment / AgentFeedback

KnowledgeFile（RAG 分块与向量存于磁盘 data/index_*.json + .emb，已下线空死表 KnowledgeChunk）
```

> **类型与时间约定（2026-11-28 Schema 全量加固）**
> - **时间类型**：全库 `DateTime` 统一使用 PostgreSQL `TIMESTAMPTZ(3)`；`Section` / `Reference` / `AnalysisResult` / `KnowledgeFile` 均具备 `createdAt` / `updatedAt` 审计列。
> - **JSON 类型**：全库 16 个结构化 JSON 列（`Project` 7 列、`KnowledgeFile.bib/metrics`、`ReviewCheck.dimensions`、`Direction` 4 列、`AgentSession.snapshot`、`AiUsageLog.metadata`）统一使用原生 PostgreSQL **`JSONB`**，读写封装见 `src/lib/prisma-json.ts`（自动剔除 `\u0000`）。历史 raw SQL 绕过层（蓝图/护照/参考文献证据列）已全部回归标准 Prisma ORM。
> - **强枚举与范围约束**：19 个核心状态/分类列统一使用 PostgreSQL 原生 `ENUM`（`UserRole`、`ProjectMode`、`ProjectLanguage`、`CitationStyle`、`KnowledgeDocumentType`、`RiskLevel`、`PlagiarismStatus`、`PlagiarismAiStatus`、`PlagiarismMatchType`、`RewriteStrategy`、`RewriteStatus`、`ReviewStatus`、`ReviewGrade`、`ReviewDimension`、`ReviewIssueStatus`、`DirectionStatus`、`AgentSessionStatus`、`AgentFeedbackRating`、`AttachmentStatus`）；相似度 `[0, 1]` 与审查总分 `[0, 100]` 建有数据库 `CHECK` 约束。
> - **非空与默认值**：`Project` 文本与枚举列均为非空 `NOT NULL @default(...)`，去除硬编码机构名默认值。
> - **存量升级**：部署脚本在 `prisma db push` 前自动执行幂等预清洗与无损转换脚本 `prisma/pre-push-clean.sql`（不依赖 `--accept-data-loss`）。

## 写作项目（Project）

| 字段 | 说明 |
|------|------|
| `template` | `sci` \| `ieee` \| `gbt7713` \| `nature` \| `cas`。护照 `config.template` 保存时同步写回此列 |
| `mode` | `review` \| `research`（证据包口径） |
| `language` | `zh` \| `en`（写作/大纲/扩写输出语言，创建时选定） |
| `citationStyle` | `gbt7714` \| `vancouver` \| `apa7` \| `ieee` |
| `charts` | JSON 字符串，图表元数据（`imageUrl` 指向磁盘 `data/charts/`，PNG/SVG/PDF **不入库**） |
| `dataClaims` | JSON `EvidenceClaim[]` |
| `dataSources` | JSON `DataSourceAnalysis[]` |
| `expandedOutlineSections` | JSON `string[]`，大纲扩写已完成任务 id（`stableHash(fullPath)`）；整章扩写时同 `sectionKey` 下子节一并标记 |
| `writingBlueprint` | JSON `WritingBlueprint`（`src/contracts/writing-blueprint.ts`），扩写前唯一计划：叙事、配图、各节要点 + **主张/证据/推理**（`sectionGuides.claim` 等） |
| `argumentBlueprint` | JSON `ArgumentBlueprint`（遗留）。**主路径已弃用**：论证并入 `writingBlueprint`；列可仍存在供旧数据只读 |
| `paperPassport` | JSON `PaperPassport`（`src/contracts/paper-passport.ts`）：8 阶段 + `config` / `literature` / `draftProgress` / `abstractSnapshot` / `reviewRound` 快照。`config` 可含可选 `template`、`chartPreset`（`nature` \| `agr_journal` \| `print_bw`） |

## Agent 会话（AgentSession · W2-CHECKPOINT）

| 字段 | 说明 |
|------|------|
| `goal` | 用户目标原文 |
| `status` | `running` \| `interrupted` \| `completed` \| `error` |
| `snapshot` | JSON `AgentSessionSnapshot`（LLM `messages` / plan / iteration / toolSummaries / **`uiTranscript` 前端气泡** / `turnStates` 每轮项目摘要…） |
| `projectId` | 可选，绑定论文项目 |

中断后续跑：`POST /api/agent` `{ sessionId, resume: true }`；列表：`GET /api/agent/sessions?projectId=&status=interrupted`；聊天历史：`GET /api/agent/sessions?projectId=&history=1`（正序 + `uiTranscript`）。

**保存策略（当前）**

- `Section`：按 key **增量 PATCH** `/api/projects/[id]/sections/[key]`
- `Reference`：**增量 PATCH** `/api/projects/[id]/references`（含 `replace`）；`(projectId, order)` **唯一约束**（SEC-03），并发 create 走 advisory lock + P2002 重试
- 外部导入可附带 `doi` / `title` / `abstract` / `openAccessUrl` 等元数据；有摘要时可写作 soft-grounded，并同步进方向知识库（摘要块可 BM25 检索；无 PDF 时状态为「摘要已索引」）
- `AnalysisResult`：**增量 PATCH** `/api/projects/[id]/analysis-results`
- `expandedOutlineSections`：随项目 **POST** `/api/projects` 写入（JSON 列）；自动保存/手动保存均走此路径
- `writingBlueprint`：`project-writing-blueprint-db.ts` 统一读写蓝图数据
- `argumentBlueprint`：遗留读写；Passport Phase 3 在有 `writingBlueprint` 时即视为论证规划完成
- 禁止前端 `saveProject` 全量覆盖 refs/analysis（已迁移，见 ENG-PR-025b）

### Agent 附件（AgentAttachment · W3-FILE-UPLOAD）

上传 → 提取文本 → `read_attachment` 供给 Agent 阅读；支持 `pin` 到项目。

| 字段 | 说明 |
|------|------|
| `userId` | String FK → User，onDelete: Cascade |
| `sessionId` | 可选，FK → AgentSession（onDelete: SetNull），会话级归属 |
| `projectId` | 可选，FK → Project（onDelete: Cascade），`pin` 到项目后填写 |
| `pinned` | 是否固定到项目（默认 `false`） |
| `fileKey` | `data/attachments/{userId}/{id}/{safeName}` 相对路径（磁盘为唯一真相） |
| `originalName` | 原始文件名（净化后存盘，`sanitizeAttachmentName` 去目录段/控制字符，截断 128） |
| `mimeType` / `size` | 上传时记录的 MIME 与字节数 |
| `status` | `extracting` \| `ready` \| `extract_failed` \| `unsupported` |
| `extractSource` | `pdf` \| `docx` \| `csv` \| `excel` \| `text` \| `image_vision` \| `image_ocr` \| `failed` |
| `extractedText` | `read_attachment` 返回内容；按 `MAX_ATTACHMENT_TEXT_CHARS`（500k）截断 |
| `createdAt` / `updatedAt` | 时间戳 |

索引：`(userId, sessionId)`、`(userId, projectId)`、`(projectId)`、`(sessionId)`、`(status)`。

**存储与上限**

- 文件存 `data/attachments/{userId}/{attachmentId}/`（`ATTACHMENT_ROOT`），单附件上限 `MAX_ATTACHMENT_MB`（20MB）。
- 前后端共享摘要类型：`src/contracts/agent-attachment.ts` `AgentAttachmentInfo`（不含全文）。
- 读文本上限：`READ_ATTACHMENT_DEFAULT_CHARS`（3000）/ `READ_ATTACHMENT_MAX_CHARS`（8000）。

### Agent 单轮反馈（AgentFeedback · 2026-11-16）

用户对某一轮回复点赞 / 踩，进评测候选池（见 [`domain/agent-eval.md`](./domain/agent-eval.md)）。

| 字段 | 说明 |
|------|------|
| `sessionId` | FK → AgentSession，onDelete: Cascade |
| `userId` | FK → User，onDelete: Cascade |
| `userTurn` | 本轮是该会话 `uiTranscript` 中第几条用户发言（0 起） |
| `rating` | `up` \| `down` |
| `tags` | 踩的原因：`not_followed` / `wrong_facts` / `stuck` / `poor_writing` / `too_slow`（`contracts/agent-feedback.ts`） |
| `comment` | 可选一句话，≤500 字 |

唯一：`(sessionId, userTurn, userId)`（改评价走 upsert，`rating=null` 删除）。索引：`(rating, createdAt)`、`(userId)`。写入 `POST /api/agent/sessions/:id/feedback`；`history=1` 列表带回本人反馈。

## 知识库（KnowledgeFile）

| 字段 | 说明 |
|------|------|
| `name` | 与 `data/pdfs/` 文件名唯一对应 |
| `documentType` | `paper` \| `patent` \| `other` |
| `bib` | JSON 书目信息（含 `issn` / `eissn` / `doi` 等，见 `contracts/knowledge.ts`） |
| `metrics` | JSON 期刊指标（ENG-PR-091：`impactFactor`、`jcrQuartile`、`citedByCount`、`oa2yrCitedness`、`hIndex` 等） |
| `chunkCount` | RAG `index_*.json` 块数 |

**数据源真相**

- 书目与分类：**Prisma `KnowledgeFile`**（ENG-PR-027/028）
- RAG 向量/BM25：`data/index_*.json` + `.emb`（见 [`domain/rag-and-knowledge.md`](./domain/rag-and-knowledge.md)）
- `data/metadata.json`：仅过渡 fallback（`USE_METADATA_JSON_FALLBACK`），新写入已停

## 审查与查重

| 模型 | 用途 |
|------|------|
| `ReviewCheck` | 四维度审查报告（JSON 存 `content` / 维度分） |
| `ReviewIssue` | 单条审查问题（`dimension`、`severity`、`status`，支持 fix/dismiss） |
| `PlagiarismCheck` | 查重会话（`status`、`maxSimilarity`、`overlapCoverage`、`aiStatus`、`overallRisk`）。`overlapCoverage` 为空表示旧口径 |
| `PlagiarismMatch` | 单条匹配（`matchType`: local / web / cross / self / ai，`sourceLength` 参与覆盖率并集） |
| `RewriteSuggestion` | 降重建议（`strategy`、`status`、采纳后可写回原文） |

业务说明：[`domain/review-plagiarism.md`](./domain/review-plagiarism.md)。

### 质量会话持久化

刷新页面或切换项目时，质量中心状态通过以下机制恢复：
- 前端 `quality-persist.ts` 序列化当前 Tab、展开状态、已采纳项到内存
- 后端 `quality-restore.ts` 从 `ReviewCheck` / `PlagiarismCheck` 恢复历史结果
- 蓝图工作区通过 `blueprint-utils.ts` 从 `Project.writingBlueprint` 恢复

## 系统与质量

| 模型 | 用途 |
|------|------|
| `SystemSetting` | Admin 加密 API Key 等 |

## 索引策略（2026-11-28 梳理）

- 已移除冗余索引：`Reference(projectId, order)`（与 `@@unique([projectId, order])` 重复）、`ReferenceSource(projectId)`（被 `@@unique([projectId, refIndex])` 前缀覆盖）。
- 已补齐高频索引与外键索引：`Project(userId, lastUpdated)`、`PlagiarismCheck(projectId, createdAt)` / `(userId)` / `(createdAt)`、`ReviewCheck(projectId, createdAt)` / `(userId)`、`RewriteSuggestion(matchId)`、`AgentSession(status, updatedAt)` / `(projectId)`、`AgentFeedback(userId)`、`AgentAttachment(projectId)` / `(sessionId)`。

## 研究方向（Direction）

| 字段 | 类型 | 说明 |
|------|------|------|
| `userId` | String FK → User | SEC-01：每用户私有（2026-07-06 迁移） |
| `slug` | String | URL 标识；唯一约束为 `@@unique([userId, slug])`（不同用户可复用同名 slug），另建 `@@index([slug])` |
| `assets` / `literatureCorpus` / `analysis` / `roadmap` | Json? | 战略规划 JSONB；`assets` PATCH 走 `FOR UPDATE` 行锁（SEC-03） |

迁移：`prisma/migrations/20260706100000_direction_owner/` — 存量方向挂到最早创建的 User。
