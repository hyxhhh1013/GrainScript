# 参与贡献与二次扩展

GrainScript 基于 **MIT License** 开源，非常欢迎提交 Issue、PR、期刊导出模板、科研绘图预设或英文界面翻译！

## 提交前本地全检门禁

提 PR 前请确保与 GitHub Actions CI 完全一致的全量检查通过：

```bash
npm run check
```

它会依次执行：
1. `npm run typecheck`（`tsc --noEmit`）
2. `npm run test`（2,100+ Vitest 单元测试）
3. `npm run lint:src`（全量 ESLint）

## 高价值扩展入口

### 1. 新增科研图表类型
所有图表类型均统一注册在 `scripts/charts/registry.json`，搭配 `scripts/charts/` 下的 Python `matplotlib` 脚本，注册后即可在绘图页与 Agent 中自动生效。

### 2. 扩展中/英双语 UI（i18n）
界面字典集中在 `src/lib/i18n.tsx`（`I18N_MESSAGES.zh` / `en`），并由单元测试 `src/__tests__/lib/i18n.test.ts` 自动守门，确保中英文键 100% 对称不遗漏。

### 3. 新增 LangGraph Agent 工具
所有 Agent 工具唯一挂载在 `src/lib/agent/tools/registry.ts`，只需注册新工具定义，无需修改外层编排循环。

### 4. 核心工程规范
- **禁止 `any`**：共享契约类型统一放 `src/contracts/`；
- **禁止组件内裸 `fetch`**：前端请求统一经 `src/services/`；
- **增量保存项目**：章节、参考文献与分析结果走增量 `PATCH` 路由。

完整细则见仓库根目录 [`CONTRIBUTING.md`](https://github.com/hyxhhh1013/GrainScript/blob/main/CONTRIBUTING.md) 与 [`AGENTS.md`](https://github.com/hyxhhh1013/GrainScript/blob/main/AGENTS.md)。
