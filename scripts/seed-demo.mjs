/**
 * GrainScript 开箱即用演示数据初始化脚本（完全幂等）。
 *
 * 用法：
 *   npm run seed:demo
 * 可选环境变量：
 *   DEMO_EMAIL (默认 demo@grainscript.dev)
 *   DEMO_PASSWORD (默认 demo123456)
 *   DEMO_NAME (默认 Demo Researcher)
 *   GRAINSCRIPT_DATA_ROOT (默认仓库根目录)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const DEMO_DIR = path.join(ROOT, "examples", "demo");
const DEMO_PROJECT_TITLE =
  "[Demo] 热解温度对生物炭理化性质及 Cd(II) 吸附性能的影响研究";

/** 加载内置示例文献与实验数据（纯函数，便于单元测试校验） */
export function loadDemoAssets() {
  const knowledgePath = path.join(DEMO_DIR, "sample-knowledge.json");
  const csvPath = path.join(DEMO_DIR, "sample-experiment.csv");
  const knowledge = JSON.parse(fs.readFileSync(knowledgePath, "utf8"));
  const csvText = fs.readFileSync(csvPath, "utf8");
  return { knowledge, csvText };
}

/** 将示例文献转换为本地 RAG 索引块（匹配 src/lib/rag.ts 的 RagChunk 形状） */
export function buildDemoRagChunks(knowledge) {
  const category = knowledge.category || "示例文献";
  const chunks = [];
  for (const paper of knowledge.papers) {
    paper.chunks.forEach((c, idx) => {
      chunks.push({
        content: c.content,
        metadata: {
          source: paper.name,
          category,
          id: `demo:${paper.name}:${idx}`,
          documentType: "paper",
          pageStart: c.pageStart ?? 1,
          pageEnd: c.pageEnd ?? 1,
          chunkIndex: idx,
          section: c.section,
        },
      });
    });
  }
  return chunks;
}

/** 生成示范项目的结构化内容与参考文献（所有正文引用均闭合在 [1]..[4] 内） */
export function buildDemoProjectPayload(knowledge) {
  const references = knowledge.papers.map((p, idx) => {
    const authors = (p.bib.authors || []).slice(0, 3).join(", ");
    const etal = (p.bib.authors || []).length > 3 ? ", et al." : ".";
    const vol = p.bib.volume ? `, ${p.bib.volume}` : "";
    const issue = p.bib.issue ? `(${p.bib.issue})` : "";
    const pages = p.bib.pages ? `: ${p.bib.pages}` : "";
    const doi = p.bib.doi ? ` DOI: ${p.bib.doi}` : "";
    return {
      order: idx + 1,
      content: `[${idx + 1}] ${authors}${etal} ${p.bib.title}${p.gbTag || "[J]"}. ${p.bib.journal}, ${p.bib.year}${vol}${issue}${pages}.${doi}`,
      doi: p.bib.doi ?? null,
      title: p.bib.title ?? null,
      abstract: p.bib.abstract ?? null,
      externalSource: "demo-seed",
    };
  });

  const outline = [
    "# 1. 引言 (Introduction)",
    "## 1.1 研究背景与重金属吸附需求",
    "## 1.2 热解温度调控生物炭性质的研究进展",
    "## 1.3 本研究目标",
    "# 2. 材料与方法 (Materials and Methods)",
    "## 2.1 生物炭梯度热解制备（300–700 °C，n=3）",
    "## 2.2 理化表征与 Cd(II) 批量吸附实验",
    "# 3. 结果与讨论 (Results and Discussion)",
    "## 3.1 热解温度对产率、pH 与比表面积的影响",
    "## 3.2 不同温度生物炭对 Cd(II) 吸附性能对比与机制探讨",
    "# 4. 结论 (Conclusion)",
  ].join("\n");

  const dataClaims = [
    {
      id: "demo-claim-1",
      statement:
        "随着热解温度从 300 °C 升高至 700 °C，生物炭平均产率由 45.3% 降至 25.9%（n=3）。",
      metric: "Biochar_Yield_pct",
      sectionHint: "results",
    },
    {
      id: "demo-claim-2",
      statement:
        "BET 比表面积在 400–600 °C 区间急剧跃升，由 48.7 m2/g 增至 264.9 m2/g，并在 700 °C 达到 298.7 m2/g。",
      metric: "BET_Surface_Area_m2_g",
      sectionHint: "results",
    },
    {
      id: "demo-claim-3",
      statement:
        "Cd(II) 吸附容量随热解温度升高由 18.6 mg/g（300 °C）提升至 54.7 mg/g（700 °C），但 600 °C 与 700 °C 间增幅趋缓。",
      metric: "Cd_Adsorption_mg_g",
      sectionHint: "results",
    },
  ];

  const sections = [
    {
      key: "introduction",
      content:
        "农田土壤与水体中的镉（Cd）污染对粮食安全构成长期威胁，生物炭因来源广泛、孔隙发达且兼具碳封存潜力而受到广泛关注[2]。大量研究表明，热解温度是决定生物炭产率、比表面积、pH 及表面官能团演化的核心工艺参数[1, 3]。在 450–600 °C 区间，挥发分析出常诱发微孔结构快速发育，使生物炭吸附性能显著提升[3]；然而高温也会导致质量产率下降并增加碱性盐分负荷，因此仍需在产率保留与吸附效能之间寻找平衡[1, 4]。本研究围绕 300–700 °C 五个热解温度梯度（每组 3 次重复），系统评估生物炭理化性质演化及其对 Cd(II) 吸附容量的调控规律。",
    },
    {
      key: "results",
      content:
        "热解温度显著改变了生物炭的产率与孔隙特征（示例数据见 examples/demo/sample-experiment.csv）。当热解温度由 300 °C 升至 700 °C 时，生物炭平均产率由 45.3% 持续下降至 25.9%（n = 3），同时 pH 值由 7.8 升至 10.6，该演化趋势与已有文献中关于有机组分挥发及灰分富集的规律一致[1]。BET 比表面积在 400–600 °C 呈现跃升式增长，由 48.7 m²/g 增至 264.9 m²/g，印证了中高温区微孔开放的关键窗口[3]。在 Cd(II) 批量吸附实验中，吸附容量由 300 °C 时的 18.6 mg/g 提升至 600 °C 时的 52.2 mg/g 及 700 °C 时的 54.7 mg/g，表明高比表面积与碱性矿物相协同促进了重金属固定[2]。",
    },
  ];

  return {
    title: DEMO_PROJECT_TITLE,
    authors: "Demo Researcher",
    affiliations: "Open Science Lab",
    abstract:
      "本示例项目展示了 GrainScript 的证据驱动科研写作工作流：基于本地 RAG 文献库与多温度梯度实验数据，展示引用真实性校验、多代理扩写与科研图表联动能力。",
    keywords: "生物炭; 热解温度; 镉吸附; 比表面积; GrainScript Demo",
    researchDirection: "生物炭与环境修复（示例）",
    mode: "research",
    language: "zh",
    template: "sci",
    citationStyle: "gbt7714",
    outline,
    dataClaims: JSON.stringify(dataClaims),
    sections,
    references,
  };
}

export async function runSeedDemo() {
  const { PrismaClient } = await import("@prisma/client");
  const bcrypt = (await import("bcryptjs")).default;
  const prisma = new PrismaClient();

  const email = process.env.DEMO_EMAIL || "demo@grainscript.dev";
  const password = process.env.DEMO_PASSWORD || "demo123456";
  const name = process.env.DEMO_NAME || "Demo Researcher";
  const dataRoot = process.env.GRAINSCRIPT_DATA_ROOT || ROOT;

  try {
    const { knowledge } = loadDemoAssets();
    const category = knowledge.category || "示例文献";
    const ragChunks = buildDemoRagChunks(knowledge);

    // 1. 写入本地 BM25 索引文件 data/index_<category>.json
    const dataDir = path.join(dataRoot, "data");
    fs.mkdirSync(dataDir, { recursive: true });
    const indexPath = path.join(dataDir, `index_${category}.json`);
    fs.writeFileSync(indexPath, JSON.stringify(ragChunks, null, 2), "utf8");

    // 2. 幂等写入 KnowledgeFile 元数据（Prisma 权威源）
    for (const paper of knowledge.papers) {
      const sizeBytes = Buffer.byteLength(JSON.stringify(paper), "utf8");
      await prisma.knowledgeFile.upsert({
        where: { name: paper.name },
        update: {
          category,
          documentType: "paper",
          size: sizeBytes,
          mtime: new Date(),
          bib: JSON.stringify(paper.bib),
          gbTag: paper.gbTag || "[J]",
          chunkCount: paper.chunks.length,
        },
        create: {
          name: paper.name,
          category,
          documentType: "paper",
          size: sizeBytes,
          mtime: new Date(),
          bib: JSON.stringify(paper.bib),
          gbTag: paper.gbTag || "[J]",
          chunkCount: paper.chunks.length,
        },
      });
    }

    // 3. 幂等创建演示用户
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      const hashed = await bcrypt.hash(password, 10);
      user = await prisma.user.create({
        data: { email, name, password: hashed, role: "user" },
      });
    }

    // 4. 幂等创建/保留示范项目
    const payload = buildDemoProjectPayload(knowledge);
    const existingProject = await prisma.project.findFirst({
      where: { userId: user.id, title: payload.title },
    });

    if (!existingProject) {
      await prisma.project.create({
        data: {
          title: payload.title,
          userId: user.id,
          authors: payload.authors,
          affiliations: payload.affiliations,
          abstract: payload.abstract,
          keywords: payload.keywords,
          researchDirection: payload.researchDirection,
          outline: payload.outline,
          template: payload.template,
          mode: payload.mode,
          language: payload.language,
          citationStyle: payload.citationStyle,
          dataClaims: payload.dataClaims,
          sections: {
            create: payload.sections,
          },
          references: {
            create: payload.references,
          },
        },
      });
    }

    console.log("[seed:demo] GrainScript 示例数据初始化完成：");
    console.log(`  示范账号: ${email} / ${password}`);
    console.log(`  示例文献: ${knowledge.papers.length} 篇（分类：${category}，索引：${indexPath}）`);
    console.log(`  示范项目: ${payload.title}`);
    console.log("  示例表格: examples/demo/sample-experiment.csv（可直接用于数据绘图/分析）");
  } finally {
    await prisma.$disconnect();
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  runSeedDemo().catch((err) => {
    console.error("[seed:demo] 初始化失败:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
