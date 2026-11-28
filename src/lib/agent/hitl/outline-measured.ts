/**
 * 大纲里的测定指标只来自已入库数据块，并带上用户已经说过的「没测 / 空白」口径。
 */

const CORRECTION = /没(有)?(做|测)|未测|空白|不是\s*0|mg\/g|HPLC|福林|只保留|不要写|删掉|没有这个/;

export function measuredIndicatorNames(fileNames: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of fileNames) {
    const name = raw.trim();
    if (!name || out.includes(name)) continue;
    out.push(name);
  }
  return out.slice(0, 24);
}

export function collectOutlineCorrections(texts: readonly string[]): string[] {
  const hits: string[] = [];
  for (const raw of texts) {
    const body = raw.replace(/^【[^】]*】\s*/g, "").replace(/\s+/g, " ").trim();
    if (body.length < 4 || !CORRECTION.test(body)) continue;
    const line = body.slice(0, 240);
    if (!hits.includes(line)) hits.push(line);
  }
  return hits.slice(-8);
}

export function outlineIndicatorBlock(
  fileNames: readonly string[],
  corrections: readonly string[],
): string {
  const names = measuredIndicatorNames(fileNames);
  const parts: string[] = [];
  if (names.length > 0) {
    parts.push(
      [
        "【已入库测定指标】结果章节和方法里的测定项目只能来自下列数据块。名单里没有的不要写。",
        "茶叶论文里常见、但这里没有的项目（咖啡碱、游离氨基酸、可溶性糖、酚氨比、抗氧化能力、酶活性、MDA、叶色表型等）不要补。",
        "知识库摘录和成稿 Word 只作背景，不得把里面的结果目录抄进来。",
        ...names.map((name) => `- ${name}`),
      ].join("\n"),
    );
  }
  if (corrections.length > 0) {
    parts.push(
      [
        "【用户已说明的范围】这些话已经说过。按它们写，不要再追问处理、时间点或方法细节。",
        ...corrections.map((line) => `- ${line}`),
      ].join("\n"),
    );
  }
  return parts.join("\n\n");
}
