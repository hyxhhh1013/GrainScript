import type { ArgTask } from "@/lib/eval/arg-bench/check";

/**
 * 按线上报错复现的参数形状（原始参数待采集脚本拉回后替换为 recorded）。
 * 线上报错：「bullets 必须是 JSON 数组字符串」「sectionSpec 不是合法 JSON」。
 */
export const ARG_TASKS: ArgTask[] = [
  {
    id: "bullets-array-passed-raw",
    tool: "write_section",
    observedError: "bullets 必须是 JSON 数组字符串",
    paramsSource: "reconstructed",
    params: {
      section: "literature_body",
      subsectionTitle: "2.1 蓝光对茶氨酸合成的影响",
      bullets: ["蓝光上调 CsTSI 表达", "410 nm 处理茶氨酸含量最高"],
    },
    expect: "accept",
  },
  {
    id: "bullets-plain-lines",
    tool: "write_section",
    observedError: "bullets 必须是 JSON 数组字符串",
    paramsSource: "reconstructed",
    params: {
      section: "introduction",
      bullets: "- 茶树新梢发育受光质调控\n- 蓝光研究集中在成株\n- 幼苗阶段证据不足",
    },
    expect: "accept",
  },
  {
    id: "bullets-json-string",
    tool: "write_section",
    observedError: "",
    paramsSource: "reconstructed",
    params: { section: "introduction", bullets: "[\"背景\",\"缺口\",\"本文目标\"]" },
    expect: "accept",
  },
  {
    id: "spec-blueprint-guide-shape",
    tool: "write_section",
    observedError: "sectionSpec 不是合法 JSON",
    paramsSource: "reconstructed",
    params: {
      section: "literature_body",
      sectionSpec: JSON.stringify({
        sectionPath: "研究进展 > 改性策略",
        keyPoints: ["酸改性", "金属负载"],
      }),
    },
    expect: "reject",
  },
  {
    id: "spec-truncated-json",
    tool: "write_section",
    observedError: "sectionSpec 不是合法 JSON",
    paramsSource: "reconstructed",
    params: {
      section: "results",
      sectionSpec: "{\"version\":1,\"sectionKey\":\"results\",\"claimCards\":[{\"claim\":\"410 nm",
    },
    expect: "reject",
  },
];
