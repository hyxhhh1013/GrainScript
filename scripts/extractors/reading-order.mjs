/**
 * 影子阅读顺序：先切横带，再在带内按 x 空隙分栏。
 * 不删页眉页脚。跨栏空隙的片段标 crossColumn，正文不得写入。
 */

const Y_TOL = 8;
const FULL_WIDTH_RATIO = 0.62;

function glueText(parts) {
  let text = "";
  for (const part of parts) {
    if (!part) continue;
    if (!text) {
      text = part;
      continue;
    }
    const prev = text[text.length - 1];
    const next = part[0];
    const cjk = (char) => /[\u4e00-\u9fff]/.test(char || "");
    text += cjk(prev) && cjk(next) ? part : ` ${part}`;
  }
  return text.replace(/[ \t]+/g, " ").trim();
}

function boxesOf(items) {
  const boxes = [];
  for (const item of items || []) {
    const str = typeof item?.str === "string" ? item.str.trim() : "";
    if (!str) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    const width =
      typeof item.width === "number" && item.width > 0
        ? item.width
        : Math.max(4, str.length * 4);
    boxes.push({ str, x, y, width, right: x + width });
  }
  return boxes;
}

function groupRawLines(boxes) {
  const sorted = [...boxes].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const box of sorted) {
    const last = lines[lines.length - 1];
    if (!last || Math.abs(last.y - box.y) > Y_TOL) {
      lines.push({ y: box.y, boxes: [box] });
    } else {
      last.boxes.push(box);
    }
  }
  for (const line of lines) line.boxes.sort((a, b) => a.x - b.x);
  return lines;
}

function pageGeom(boxes) {
  if (boxes.length === 0) return { minX: 0, maxR: 1, width: 1 };
  const lefts = boxes.map((box) => box.x).sort((a, b) => a - b);
  const rights = boxes.map((box) => box.right).sort((a, b) => a - b);
  const lo = Math.floor((lefts.length - 1) * 0.04);
  const hi = Math.ceil((rights.length - 1) * 0.96);
  const minX = lefts[lo] ?? lefts[0];
  const maxR = rights[hi] ?? rights[rights.length - 1];
  return { minX, maxR, width: Math.max(1, maxR - minX) };
}

function gapsOnLine(lineBoxes) {
  const gaps = [];
  for (let i = 1; i < lineBoxes.length; i++) {
    const gap = lineBoxes[i].x - lineBoxes[i - 1].right;
    if (gap >= 1) {
      gaps.push({
        gap,
        at: lineBoxes[i].x,
      });
    }
  }
  return gaps;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 栏缝是多行上反复出现、且明显宽于字距的空隙。不用页宽的固定比例。 */
function gutterInsidePage(at, geom) {
  const rel = (at - geom.minX) / geom.width;
  return rel >= 0.16 && rel <= 0.92;
}

function detectGutters(lines, pageW, geom) {
  const all = [];
  for (const line of lines) all.push(...gapsOnLine(line.boxes));
  if (all.length === 0) return [];
  const ordinary = all.map((gap) => gap.gap).filter((gap) => gap < 14);
  const typical = median(ordinary) || 3;
  const minGap = Math.max(10, Math.min(18, typical * 2.6));
  const wide = all.filter((gap) => gap.gap >= minGap);
  if (wide.length === 0) return [];

  const clusters = [];
  const tolerance = Math.max(8, pageW * 0.035);
  for (const gap of wide) {
    const cluster = clusters.find((item) => Math.abs(item.at - gap.at) <= tolerance);
    if (!cluster) {
      clusters.push({ at: gap.at, count: 1 });
      continue;
    }
    cluster.at = (cluster.at * cluster.count + gap.at) / (cluster.count + 1);
    cluster.count += 1;
  }

  return clusters
    .filter((cluster) => {
      if (cluster.count < 2 || !gutterInsidePage(cluster.at, geom)) return false;
      const spanning = lines.filter((line) => {
        const left = line.boxes.some((box) => box.right <= cluster.at - 4);
        const right = line.boxes.some((box) => box.x >= cluster.at - 2);
        return left && right;
      }).length;
      return spanning >= 2 && cluster.count >= Math.max(2, Math.ceil(spanning * 0.4));
    })
    .map((cluster) => cluster.at)
    .sort((a, b) => a - b);
}

function splitSegments(lineBoxes, gutters) {
  if (lineBoxes.length === 0) return [];
  if (gutters.length === 0) return [lineBoxes];
  const segs = [];
  let cur = [lineBoxes[0]];
  for (let i = 1; i < lineBoxes.length; i++) {
    const gap = lineBoxes[i].x - lineBoxes[i - 1].right;
    const atGutter = gap >= 8 && gutters.some((gutter) => Math.abs(lineBoxes[i].x - gutter) <= 14);
    if (atGutter) {
      segs.push(cur);
      cur = [lineBoxes[i]];
    } else {
      cur.push(lineBoxes[i]);
    }
  }
  segs.push(cur);
  return segs;
}

function segSpan(seg) {
  return {
    left: seg[0].x,
    right: seg[seg.length - 1].right,
    text: glueText(seg.map((b) => b.str)),
  };
}

function isFullWidth(seg, geom) {
  const span = segSpan(seg);
  const wide = span.right - span.left >= geom.width * FULL_WIDTH_RATIO;
  const reachLeft = span.left - geom.minX <= geom.width * 0.12;
  const reachRight = geom.maxR - span.right <= geom.width * 0.12;
  return wide && reachLeft && reachRight;
}

function finish(lines) {
  const bodyText = lines
    .filter((line) => !line.crossColumn && line.text)
    .map((line) => line.text)
    .join("\n");
  return { lines, bodyText };
}

/**
 * @param {Array<{ str: string, transform?: number[], width?: number }>} items
 */
function crossesGutter(seg, gutters) {
  const span = segSpan(seg);
  return gutters.some((mid) => span.left < mid - 18 && span.right > mid + 18);
}

export function orderPage(items) {
  const boxes = boxesOf(items);
  const geom = pageGeom(boxes);
  const rawLines = groupRawLines(boxes);
  const gutters = detectGutters(rawLines, geom.width, geom);
  const described = rawLines.map((line) => {
    const segs = splitSegments(line.boxes, gutters);
    const span = segs.length === 1 ? segSpan(segs[0]) : null;
    const crosses = span ? crossesGutter(segs[0], gutters) : false;
    const centered = span ? span.right - span.left >= geom.width * 0.36 : false;
    return {
      y: line.y,
      segs,
      full: segs.length === 1 && (isFullWidth(segs[0], geom) || (crosses && centered)),
    };
  });

  const multi = described.filter((line) => line.segs.length >= 2);
  if (multi.length === 0) {
    return finish(
      described
        .filter((line) => line.segs.length === 1)
        .map((line) => ({
          text: segSpan(line.segs[0]).text,
          y: line.y,
          column: 0,
          crossColumn: false,
        })),
    );
  }

  const mids = gutters;
  const centers = [];
  for (const line of multi) {
    for (const seg of line.segs) {
      if (crossesGutter(seg, gutters)) continue;
      const span = segSpan(seg);
      const center = (span.left + span.right) / 2;
      if (!centers.some((x) => Math.abs(x - center) < geom.width * 0.18)) {
        centers.push(center);
      }
    }
  }
  centers.sort((a, b) => a - b);
  if (centers.length === 0) centers.push(geom.minX);

  const columnOf = (seg) => {
    const span = segSpan(seg);
    const center = (span.left + span.right) / 2;
    let best = 0;
    let bestD = Infinity;
    centers.forEach((columnCenter, index) => {
      const distance = Math.abs(columnCenter - center);
      if (distance < bestD) {
        bestD = distance;
        best = index;
      }
    });
    return best;
  };

  const bands = [];
  let index = 0;
  while (index < described.length) {
    const full = described[index].full;
    const group = [];
    while (index < described.length && described[index].full === full) {
      group.push(described[index]);
      index += 1;
    }
    bands.push({ type: full ? "full" : "columns", lines: group });
  }

  const output = [];
  for (const band of bands) {
    if (band.type === "full") {
      for (const line of band.lines) {
        output.push({
          text: segSpan(line.segs[0]).text,
          y: line.y,
          column: null,
          crossColumn: false,
        });
      }
      continue;
    }
    const buckets = centers.map(() => []);
    for (const line of band.lines) {
      for (const seg of line.segs) {
        const span = segSpan(seg);
        buckets[columnOf(seg)].push({
          text: span.text,
          y: line.y,
          column: columnOf(seg),
          crossColumn: crossesGutter(seg, mids),
        });
      }
    }
    for (const bucket of buckets) output.push(...bucket);
  }
  return finish(output);
}

/**
 * 跨栏只丢掉那一句。整页不再退回按 Y/X 拼出来的旧正文。
 * 新正文为空时才保留旧文本。
 */
export function shadowPageFromItems(items, oldText) {
  const ordered = orderPage(items);
  const crossColumn = ordered.lines.filter((line) => line.crossColumn).length;
  if (!ordered.bodyText.trim() && oldText) {
    return {
      text: oldText,
      keptOld: true,
      crossColumn,
      lines: ordered.lines,
    };
  }
  return {
    text: ordered.bodyText,
    keptOld: false,
    crossColumn,
    lines: ordered.lines,
  };
}

export function readingLines(items) {
  return orderPage(items).lines
    .filter((line) => !line.crossColumn && line.text)
    .map((line) => line.text);
}

export function normalizeMarginKey(text) {
  return String(text || "")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function marginZone(y, minY, maxY) {
  const span = Math.max(1, maxY - minY);
  const band = Math.max(24, span * 0.12);
  if (y >= maxY - band) return "top";
  if (y <= minY + band) return "bottom";
  return "body";
}

/**
 * 只删页面最上、最下一带里，去掉数字后仍在至少 3 页重复的行。
 * @param {{ lines: { text: string, y: number }[] }[]} pages
 */
export function stripRepeatedMarginLines(pages) {
  const zoned = (pages || []).map((page) => {
    const ys = (page.lines || []).map((line) => line.y);
    const minY = ys.length ? Math.min(...ys) : 0;
    const maxY = ys.length ? Math.max(...ys) : 0;
    return (page.lines || []).map((line) => ({
      ...line,
      zone: marginZone(line.y, minY, maxY),
    }));
  });

  const counts = new Map();
  for (const lines of zoned) {
    const seen = new Set();
    for (const line of lines) {
      if (line.zone === "body") continue;
      const key = `${line.zone}\0${normalizeMarginKey(line.text)}`;
      if (!normalizeMarginKey(line.text) || seen.has(key)) continue;
      seen.add(key);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  return zoned.map((lines) => ({
    lines: lines
      .filter((line) => {
        if (line.zone === "body") return true;
        const key = `${line.zone}\0${normalizeMarginKey(line.text)}`;
        return (counts.get(key) || 0) < 3;
      })
      .map(({ text, y }) => ({ text, y })),
  }));
}
