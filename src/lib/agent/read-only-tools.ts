import { DERIVED_READ_ONLY_TOOLS } from "@/lib/agent/core/tool-meta";

/** 只读 / 不改项目的工具：成功调用不算「这一轮做出了东西」（派生自 core/tool-meta.ts） */
export const READ_ONLY_TOOLS: ReadonlySet<string> = DERIVED_READ_ONLY_TOOLS;
