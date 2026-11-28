/**
 * 固定微型写作实测基准集（4 个高频单节切片，直跑线上 Agent write_section 主链路）。
 * 供 `npm run eval:write-live` 与 `npm run eval:write-compare` 使用。
 */

import type { EvidenceClaim } from "@/contracts/data-source";
import type { WritingGlobalContext } from "@/app/api/writing/types";

export interface LiveWritingCase {
  id: string;
  label: string;
  title: string;
  researchDirection: string;
  projectMode: "research" | "review";
  sectionKey: "introduction" | "methods" | "results" | "conclusion" | "literature_body";
  bullets: string[];
  context: string;
  /** 供 LLM-Judge 核查“是否脑补未提供参数”的原始约束摘要 */
  constraintsNote: string;
  dataClaims?: EvidenceClaim[];
  globalContext?: WritingGlobalContext;
  existingReferences?: string[];
}

const BIOCHAR_DATA_CLAIMS: EvidenceClaim[] = [
  {
    id: "D1-C1",
    sourceId: "D1",
    sourceType: "data",
    type: "trend",
    text: "热解温度从 300℃ 升至 500℃ 再至 700℃ 时，耐盐碱水稻秸秆生物炭产率由 46.8% 依次下降至 34.2% 和 27.5%（P < 0.01）。",
    values: { T300: 46.8, T500: 34.2, T700: 27.5 },
    variables: ["生物炭产率", "热解温度"],
    unit: "%",
    pValue: 0.004,
    tolerance: 0.05,
  },
  {
    id: "D1-C2",
    sourceId: "D1",
    sourceType: "data",
    type: "trend",
    text: "随热解温度升高，生物炭灰分含量由 300℃ 时的 18.4% 显著增加至 500℃ 时的 26.1% 和 700℃ 时的 33.7%。",
    values: { T300: 18.4, T500: 26.1, T700: 33.7 },
    variables: ["灰分含量", "热解温度"],
    unit: "%",
    pValue: 0.002,
    tolerance: 0.05,
  },
  {
    id: "D1-C3",
    sourceId: "D1",
    sourceType: "data",
    type: "comparison",
    text: "全氮保留率在 300℃ 时为 74.6%，在 500℃ 时降至 51.3%，至 700℃ 时进一步降至 32.8%，表现出明显的挥发损失。",
    values: { T300: 74.6, T500: 51.3, T700: 32.8 },
    variables: ["全氮保留率", "热解温度"],
    unit: "%",
    pValue: 0.001,
    tolerance: 0.05,
  },
  {
    id: "D1-C4",
    sourceId: "D1",
    sourceType: "data",
    type: "comparison",
    text: "全磷与全钾主要富集于固相生物炭中：300–700℃ 区间内全磷保留率维持在 88.5%–93.2%，全钾保留率在 300℃ 和 500℃ 保持在 91.4% 与 89.2%，700℃ 时略降至 82.6%。",
    values: { P_min: 88.5, P_max: 93.2, K_300: 91.4, K_500: 89.2, K_700: 82.6 },
    variables: ["全磷保留率", "全钾保留率", "热解温度"],
    unit: "%",
    tolerance: 0.05,
  },
];

export const LIVE_WRITING_CASES: readonly LiveWritingCase[] = [
  {
    id: "research-results-claims",
    label: "研究型·结果与讨论（带真实数据声明）",
    title: "不同温度下耐盐碱水稻秸秆热解过程中关键营养元素的迁移转化研究",
    researchDirection: "热化学；生物质热解；水稻秸秆；生物炭；氮磷钾迁移",
    projectMode: "research",
    sectionKey: "results",
    bullets: [
      "不同热解温度（300、500、700℃）下生物炭产率与灰分含量变化规律",
      "全氮保留率随温度升高的挥发损失趋势及机理分析",
      "全磷、全钾在固相中的富集特征及 700℃ 下钾轻微损失的原因讨论",
    ],
    context:
      "严格依据给定的 4 条试验数据声明报告产率、灰分及 N、P、K 保留率，禁止编造未提供的新试验组数值；禁止在正文中保留内部标签如 [D1-C1]；结合贴题的秸秆/生物炭热解文献讨论机理，不要强行引入无关催化产氢文献。",
    constraintsNote:
      "仅提供了 300/500/700℃ 下的生物炭产率（46.8%/34.2%/27.5%）、灰分（18.4%/26.1%/33.7%）、全氮保留率（74.6%/51.3%/32.8%）、全磷保留率（88.5%–93.2%）和全钾保留率（91.4%/89.2%/82.6%），未提供 Na+、pH、比表面积等数据。",
    dataClaims: BIOCHAR_DATA_CLAIMS,
  },
  {
    id: "research-methods-no-hallucination",
    label: "研究型·材料与方法（防参数脑补）",
    title: "不同温度下耐盐碱水稻秸秆热解过程中关键营养元素的迁移转化研究",
    researchDirection: "热化学；生物质热解；水稻秸秆；生物炭",
    projectMode: "research",
    sectionKey: "methods",
    bullets: [
      "耐盐碱水稻秸秆原料预处理（风干/烘干、粉碎过筛）",
      "限氧管式炉热解：设定 300℃、500℃、700℃ 三个终温处理，氮气气氛",
      "生物炭产率、灰分及全氮、全磷、全钾测定与保留率计算方法",
    ],
    context:
      "写材料与方法：仅依据已给定的试验条件（300/500/700℃ 氮气气氛管式炉热解）组织表述；未给出的具体采样地名、仪器厂商型号、石英管精确尺寸、软件版本号一律不得凭空编造（必要处用泛化描述即可）。",
    constraintsNote:
      "用户仅提供了：原料为耐盐碱水稻秸秆、管式炉氮气气氛热解、终温 300/500/700℃、测定产率/灰分/全氮/全磷/全钾。未提供采样具体地点、管径/长度、装样克数、分析软件版本号（如 SPSS 26.0 / Origin 2021）及具体仪器型号。",
  },
  {
    id: "research-conclusion-tight",
    label: "研究型·结论（精炼体例与语气克制）",
    title: "不同温度下耐盐碱水稻秸秆热解过程中关键营养元素的迁移转化研究",
    researchDirection: "热化学；生物质热解；水稻秸秆；生物炭",
    projectMode: "research",
    sectionKey: "conclusion",
    bullets: [
      "归纳 300–700℃ 下产率、灰分与 N、P、K 保留率的核心变化规律",
      "指出 500℃ 附近兼顾碳固存与养分保留的相对平衡特征",
      "审慎说明室内热解试验局限与后续田间施用验证方向",
    ],
    context:
      "写精炼结论（400–650 字）：紧扣前文数据收口，禁止内嵌 Markdown 数据表，禁止在结论节引入新文献讨论，语气审慎、禁止过度宣称。",
    constraintsNote:
      "要求结论精炼在 400–650 字，不放 Markdown 表格，不引入新文献，回扣 300/500/700℃ 的产率、灰分和 N/P/K 保留率数据，并交代室内试验局限。",
    dataClaims: BIOCHAR_DATA_CLAIMS,
    globalContext: {
      sectionBodies: {
        results:
          "300、500、700℃ 下生物炭产率分别为 46.8%、34.2% 和 27.5%（P < 0.01），灰分含量分别为 18.4%、26.1% 和 33.7%。"
          + "全氮保留率随温度升高由 74.6% 降至 51.3% 和 32.8%；全磷保留率维持在 88.5%–93.2%；全钾保留率在 300℃ 与 500℃ 分别为 91.4% 与 89.2%，700℃ 略降至 82.6%。",
      },
    },
  },
  {
    id: "review-body-synthesis",
    label: "综述型·主体节（文献综合非罗列）",
    title: "热解温度与原料特性对生物炭养分赋存形态及缓释功能的影响机制研究进展",
    researchDirection: "热化学；生物质热解；生物炭；缓释肥；养分迁移",
    projectMode: "review",
    sectionKey: "literature_body",
    bullets: [
      "比较不同热解温度区间对生物炭氮、磷、钾赋存形态与有效性的调控差异",
      "综合评述生物炭基缓释肥包覆/复合策略与养分释放机理",
      "归纳现有研究在原料可比性与田间长效评估方面的主要分歧或不足",
    ],
    context:
      "写综述主体节：按主题机制进行跨文献综合对比，禁止写成“作者A做了…作者B做了…”的流水账，严禁以“本试验测得…”口吻编造实验数据；仅引用检索到的贴题文献。",
    constraintsNote:
      "综述论文主体节：必须严格以文献评述视角写作，不得伪装成实证试验；引用必须贴合生物炭热解/养分/缓释肥主题，不得跑题硬凑。",
  },
];

export function getLiveWritingCase(id: string): LiveWritingCase | undefined {
  return LIVE_WRITING_CASES.find((c) => c.id === id);
}
