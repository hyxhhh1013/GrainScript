"""
多面板机理图合成（a/b/c）— 顶刊级多版式矢量 layout 引擎。

支持 4 种学术版式（panel_layout，默认 auto 智能推断）：
- tracks     : 上中双横向泳道 + 底部全宽综合卡片带（适合双通道/时间尺度错配/机制对比）
- converge   : 上二下一汇合构图（上排 (a)(b) 并行垂流 + 跨栏汇合箭头 → 下排全宽 (c) 横排卡片）
- asymmetric : 左主右辅非对称拼版（左侧核心主路径 + 右侧上下双横向分面）
- columns    : 经典并列栏（适合 2 栏或平级多栏对照）

特性：
- 低饱和多栏学术色系（print_bw 保持黑白印刷友好）
- CJK 视觉宽度换行 + 分号语义断行 + 中文避头尾
- 链式 / 简单分叉流图直接在 Matplotlib 中矢量绘制（支持纵向、横向泳道与综合卡片三种呈现）
- 复杂拓扑自动回退 Graphviz (flow_diagram_v2)

用法: python mechanism_panel.py --config cfg.json --output out.png
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from collections import deque
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch, Polygon, Rectangle
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flow_diagram_v2 import draw_flow_chart  # noqa: E402
from font_setup import apply_cjk_font_rcparams  # noqa: E402
from _shared import escape_html  # noqa: E402

PANEL_PALETTES: dict[str, list[dict[str, str]]] = {
    "nature": [
        {
            "accent": "#1B5E8A",      # Ocean Blue
            "header_bg": "#EAF2F8",
            "card_bg": "#FAFCFE",
            "border": "#C5D8E8",
            "node_fill": "#FFFFFF",
            "node_border": "#88B0CE",
            "start_fill": "#E0EEF8",
            "callout_bg": "#EDF4FA",
            "pill_bg": "#FFFFFF",
            "text": "#17212B",
            "muted": "#4A5A6A",
            "footnote": "#7F2F2F",
        },
        {
            "accent": "#1B6B52",      # Forest Teal
            "header_bg": "#E9F5F0",
            "card_bg": "#FAFDFB",
            "border": "#BFE0D2",
            "node_fill": "#FFFFFF",
            "node_border": "#7EBAA4",
            "start_fill": "#DEF2EA",
            "callout_bg": "#ECF7F2",
            "pill_bg": "#FFFFFF",
            "text": "#142620",
            "muted": "#476057",
            "footnote": "#7F2F2F",
        },
        {
            "accent": "#B45309",      # Warm Amber / Terracotta
            "header_bg": "#FDF2E6",
            "card_bg": "#FFFCF8",
            "border": "#E9CBAF",
            "node_fill": "#FFFFFF",
            "node_border": "#D9A272",
            "start_fill": "#FBE7D0",
            "callout_bg": "#FEF6EC",
            "pill_bg": "#FFFFFF",
            "text": "#281D14",
            "muted": "#6B5544",
            "footnote": "#7F2F2F",
        },
        {
            "accent": "#6B3FA0",      # Muted Plum
            "header_bg": "#F2ECF9",
            "card_bg": "#FCF9FE",
            "border": "#D5C5E8",
            "node_fill": "#FFFFFF",
            "node_border": "#AD93CC",
            "start_fill": "#EAE0F6",
            "callout_bg": "#F5F0FA",
            "pill_bg": "#FFFFFF",
            "text": "#22192B",
            "muted": "#5C4E6A",
            "footnote": "#7F2F2F",
        },
    ],
    "agr_journal": [
        {
            "accent": "#1E663C",
            "header_bg": "#EAF4EE",
            "card_bg": "#FAFDFA",
            "border": "#C1D9C9",
            "node_fill": "#FFFFFF",
            "node_border": "#82B696",
            "start_fill": "#DFF0E5",
            "callout_bg": "#EEF7F1",
            "pill_bg": "#FFFFFF",
            "text": "#13261C",
            "muted": "#4B6154",
            "footnote": "#8C2D2D",
        },
        {
            "accent": "#1E5B88",
            "header_bg": "#EBF3F9",
            "card_bg": "#FAFCFE",
            "border": "#C4D8E8",
            "node_fill": "#FFFFFF",
            "node_border": "#84AECE",
            "start_fill": "#E1EEF8",
            "callout_bg": "#EEF5FA",
            "pill_bg": "#FFFFFF",
            "text": "#16222C",
            "muted": "#4B5D6B",
            "footnote": "#8C2D2D",
        },
        {
            "accent": "#A65B12",
            "header_bg": "#FBF2E6",
            "card_bg": "#FFFCF8",
            "border": "#E6CCB0",
            "node_fill": "#FFFFFF",
            "node_border": "#D4A372",
            "start_fill": "#F8E8D2",
            "callout_bg": "#FDF5EB",
            "pill_bg": "#FFFFFF",
            "text": "#261C12",
            "muted": "#665442",
            "footnote": "#8C2D2D",
        },
        {
            "accent": "#4A5568",
            "header_bg": "#EFF2F6",
            "card_bg": "#FBFCFD",
            "border": "#CBD4DF",
            "node_fill": "#FFFFFF",
            "node_border": "#94A3B8",
            "start_fill": "#E6EBF1",
            "callout_bg": "#F2F5F8",
            "pill_bg": "#FFFFFF",
            "text": "#1A202C",
            "muted": "#4A5568",
            "footnote": "#8C2D2D",
        },
    ],
    "print_bw": [
        {
            "accent": "#1A1A1A",
            "header_bg": "#EFEFEF",
            "card_bg": "#FFFFFF",
            "border": "#888888",
            "node_fill": "#FFFFFF",
            "node_border": "#444444",
            "start_fill": "#F2F2F2",
            "callout_bg": "#F6F6F6",
            "pill_bg": "#FFFFFF",
            "text": "#111111",
            "muted": "#444444",
            "footnote": "#111111",
        },
        {
            "accent": "#333333",
            "header_bg": "#EAEAEA",
            "card_bg": "#FFFFFF",
            "border": "#888888",
            "node_fill": "#FFFFFF",
            "node_border": "#555555",
            "start_fill": "#EFEFEF",
            "callout_bg": "#F5F5F5",
            "pill_bg": "#FFFFFF",
            "text": "#111111",
            "muted": "#444444",
            "footnote": "#111111",
        },
        {
            "accent": "#1A1A1A",
            "header_bg": "#F3F3F3",
            "card_bg": "#FFFFFF",
            "border": "#777777",
            "node_fill": "#FFFFFF",
            "node_border": "#333333",
            "start_fill": "#EBEBEB",
            "callout_bg": "#F7F7F7",
            "pill_bg": "#FFFFFF",
            "text": "#111111",
            "muted": "#444444",
            "footnote": "#111111",
        },
    ],
}

_NO_LINE_START = set("，。；：、！？）》】」』”’.,;:!?)]}—–-~～%")
_NO_LINE_END = set("（《【「『“‘([")

_TRACKS_CUE_RE = re.compile(
    r"窗口|尺度|周期|时间|通道|对比|错配|路径|阶段|window|scale|mismatch|track|pathway|vs\b",
    re.IGNORECASE,
)
_SYNTHESIS_CUE_RE = re.compile(
    r"落地|环节|调控|耦合|综合|启示|应用|策略|途径|汇总|协同|总结|影响|效应|impact|strategy|coupling|integration|summary",
    re.IGNORECASE,
)


def _char_visual_width(ch: str) -> float:
    code = ord(ch)
    if ch in "—–…":
        return 1.8
    if code > 0x2E7F:
        return 2.0
    if ch.isupper() or ch in "WM@#%&":
        return 1.15
    if ch in "ilI1.,:;|! ":
        return 0.65
    return 1.0


def _wrap_cjk(text: str, max_units: float) -> list[str]:
    """按 CJK 视觉宽度换行，并执行中文避头尾（杜绝行首孤立标点与孤立单字尾行）。"""
    out: list[str] = []
    max_u = max(8.0, float(max_units))
    for raw_para in str(text).split("\n"):
        para = raw_para.strip()
        if not para:
            continue
        total_w = sum(_char_visual_width(c) for c in para)
        if total_w > max_u and "；" in para:
            segments = [s.strip() for s in para.split("；") if s.strip()]
            if len(segments) >= 2:
                rebuilt: list[str] = []
                for idx, seg in enumerate(segments):
                    piece = f"{seg}；" if idx < len(segments) - 1 else seg
                    if sum(_char_visual_width(c) for c in piece) <= max_u * 1.04:
                        rebuilt.append(piece)
                    else:
                        rebuilt.extend(_wrap_cjk(piece, max_u))
                out.extend(rebuilt)
                continue
        cur: list[str] = []
        cur_w = 0.0
        i = 0
        n = len(para)
        while i < n:
            ch = para[i]
            if ch.isascii() and (ch.isalnum() or ch in "-_/"):
                j = i
                while j < n and para[j].isascii() and (para[j].isalnum() or para[j] in "-_/"):
                    j += 1
                token = para[i:j]
                tw = sum(_char_visual_width(c) for c in token)
                if cur and cur_w + tw > max_u and tw <= max_u * 0.85:
                    out.append("".join(cur).rstrip())
                    cur = [token]
                    cur_w = tw
                else:
                    cur.append(token)
                    cur_w += tw
                i = j
                continue

            cw = _char_visual_width(ch)
            if cur and cur_w + cw > max_u:
                if ch in _NO_LINE_START:
                    cur.append(ch)
                    out.append("".join(cur).rstrip())
                    cur = []
                    cur_w = 0.0
                    i += 1
                    continue
                if cur[-1] in _NO_LINE_END and len(cur) > 1:
                    carry = cur.pop()
                    out.append("".join(cur).rstrip())
                    cur = [carry, ch]
                    cur_w = _char_visual_width(carry) + cw
                    i += 1
                    continue
                out.append("".join(cur).rstrip())
                cur = [] if ch == " " else [ch]
                cur_w = 0.0 if ch == " " else cw
                i += 1
            else:
                cur.append(ch)
                cur_w += cw
                i += 1
        if cur:
            line = "".join(cur).strip()
            if line:
                out.append(line)
    return out or [str(text).strip()]


def _panel_flow_info(panel: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    for b in panel.get("blocks") or []:
        if str(b.get("type") or "").lower() in ("flow_subgraph", "flow"):
            return (b.get("nodes") or [], b.get("edges") or [])
    return ([], [])


def _panel_text_summary(panel: dict[str, Any]) -> str:
    parts = [str(panel.get("title") or "")]
    for b in panel.get("blocks") or []:
        if str(b.get("type") or "").lower() in ("text", "callout"):
            parts.append(str(b.get("content") or b.get("text") or ""))
    return " ".join(parts)


def _has_non_flow_media(panels: list[dict[str, Any]]) -> bool:
    for p in panels:
        for b in p.get("blocks") or []:
            if str(b.get("type") or "").lower() in ("image", "molecule"):
                return True
    return False


def _resolve_panel_layout(config: dict[str, Any], panels: list[dict[str, Any]]) -> str:
    raw = str(config.get("panel_layout") or config.get("layout") or "auto").strip().lower()
    if raw in ("tracks", "converge", "asymmetric", "columns"):
        if len(panels) != 3 and raw in ("tracks", "converge", "asymmetric"):
            return "columns"
        return raw

    n = len(panels)
    if n != 3 or _has_non_flow_media(panels):
        return "columns"

    title_all = str(config.get("title") or "") + " " + " ".join(_panel_text_summary(p) for p in panels)
    n0, _ = _panel_flow_info(panels[0])
    n1, _ = _panel_flow_info(panels[1])
    n2, _ = _panel_flow_info(panels[2])

    # 3 栏且 (a)(b) 节点数适中（≤5）+ 有时间尺度/窗口/对比线索 → 横向双泳道 + 底部综合卡片
    if _TRACKS_CUE_RE.search(title_all) and 2 <= len(n0) <= 5 and 2 <= len(n1) <= 5:
        return "tracks"

    # (c) 具有综合/落地/策略语义，或 (c) 节点更少更长 → 上二下一汇合构图
    if _SYNTHESIS_CUE_RE.search(_panel_text_summary(panels[2])):
        return "converge"

    if len(n0) >= len(n1) + 2 and len(n0) >= len(n2) + 2:
        return "asymmetric"

    return "converge"


def _compute_flow_layers(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> list[list[dict[str, Any]]] | None:
    if not nodes or len(nodes) > 8:
        return None

    node_map: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for idx, nd in enumerate(nodes):
        nid = str(nd.get("id") or f"n{idx}")
        node_map[nid] = {**nd, "id": nid}
        order.append(nid)

    adj: dict[str, list[str]] = {nid: [] for nid in order}
    indeg: dict[str, int] = {nid: 0 for nid in order}
    valid_edges: list[tuple[str, str]] = []
    for e in edges:
        u = str(e.get("from") or e.get("source") or "")
        v = str(e.get("to") or e.get("target") or "")
        if u in node_map and v in node_map and u != v:
            adj[u].append(v)
            indeg[v] += 1
            valid_edges.append((u, v))

    if not valid_edges:
        return [[node_map[nid]] for nid in order]

    rank: dict[str, int] = {}
    q: deque[str] = deque([nid for nid in order if indeg[nid] == 0])
    if not q:
        q.append(order[0])
    for nid in q:
        rank[nid] = 0

    visited = 0
    while q:
        u = q.popleft()
        visited += 1
        for v in adj[u]:
            rank[v] = max(rank.get(v, 0), rank[u] + 1)
            indeg[v] -= 1
            if indeg[v] == 0:
                q.append(v)

    if visited < len(order):
        return None

    layers_map: dict[int, list[dict[str, Any]]] = {}
    for nid in order:
        r = rank.get(nid, 0)
        layers_map.setdefault(r, []).append(node_map[nid])

    layers = [layers_map[r] for r in sorted(layers_map.keys())]
    if any(len(layer) > 2 for layer in layers):
        return None
    return layers


def _render_flow_subgraph_graphviz(
    block: dict[str, Any],
    preset: str,
    accent: str,
    tmp_dir: str,
) -> str | None:
    nodes = block.get("nodes") or []
    edges = block.get("edges") or []
    if not nodes:
        return None
    cfg = {
        "title": block.get("title") or "",
        "direction": block.get("direction") or "vertical",
        "nodes": nodes,
        "edges": edges,
        "preset": preset,
        "default_color": accent,
        "export_formats": ["png"],
        "panel_label": "",
        "look": "journal",
        "columns": 1,
    }
    out = os.path.join(tmp_dir, f"flow_{abs(hash(json.dumps(cfg, sort_keys=True))) % 10_000_000}.png")
    try:
        draw_flow_chart(cfg, out)
        return out if os.path.exists(out) else None
    except Exception:
        return None


def _draw_panel_shell(
    ax,
    panel: dict[str, Any],
    colors: dict[str, str],
    panel_w_in: float,
    panel_h_in: float,
    title_fs: float,
    inline_subtitle: str = "",
    subtitle_fs: float = 6.9,
) -> float:
    """绘制面板圆角卡片 + 顶部色带 + (a)/(b)/(c) 实心角标 + 标题（可选右侧内联副标题）。返回内容区顶部 y。"""
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    ax.add_patch(
        FancyBboxPatch(
            (0.008, 0.012),
            0.984,
            0.976,
            boxstyle="round,pad=0,rounding_size=0.022",
            linewidth=0.95,
            edgecolor=colors["border"],
            facecolor=colors["card_bg"],
            transform=ax.transAxes,
            clip_on=False,
            zorder=0,
        )
    )

    header_h = min(0.30, max(0.10, 0.40 / max(panel_h_in, 0.8)))
    header_y0 = 0.988 - header_h
    ax.add_patch(
        FancyBboxPatch(
            (0.010, header_y0),
            0.980,
            header_h,
            boxstyle="round,pad=0,rounding_size=0.020",
            linewidth=0,
            facecolor=colors["header_bg"],
            transform=ax.transAxes,
            zorder=1,
        )
    )
    ax.add_patch(
        Rectangle(
            (0.010, header_y0),
            0.980,
            header_h * 0.42,
            linewidth=0,
            facecolor=colors["header_bg"],
            transform=ax.transAxes,
            zorder=1,
        )
    )
    ax.plot(
        [0.010, 0.990],
        [header_y0, header_y0],
        transform=ax.transAxes,
        color=colors["border"],
        lw=0.75,
        zorder=2,
    )
    ax.plot(
        [0.026, 0.974],
        [0.985, 0.985],
        transform=ax.transAxes,
        color=colors["accent"],
        lw=2.2,
        solid_capstyle="round",
        zorder=3,
    )

    label = escape_html(str(panel.get("id") or panel.get("label") or "").strip())
    title = escape_html(str(panel.get("title") or "").strip())
    header_mid_y = header_y0 + header_h * 0.50

    # 按物理英寸宽定角标宽度，避免宽面板里角标被拉得很胖
    badge_w_in = 0.34 if len(label) <= 2 else 0.44
    badge_w = min(0.14, max(0.036, badge_w_in / max(panel_w_in, 1.0)))
    pad_x = min(0.04, max(0.014, 0.12 / max(panel_w_in, 1.0)))

    if label:
        badge_h = header_h * 0.58
        ax.add_patch(
            FancyBboxPatch(
                (pad_x, header_mid_y - badge_h / 2.0),
                badge_w,
                badge_h,
                boxstyle="round,pad=0,rounding_size=0.010",
                linewidth=0,
                facecolor=colors["accent"],
                transform=ax.transAxes,
                zorder=3,
            )
        )
        ax.text(
            pad_x + badge_w / 2.0,
            header_mid_y,
            f"({label})",
            transform=ax.transAxes,
            fontsize=title_fs - 0.5,
            fontweight="bold",
            color="#FFFFFF",
            va="center",
            ha="center",
            zorder=4,
        )
        title_x = pad_x + badge_w + pad_x * 0.65
    else:
        title_x = pad_x

    if inline_subtitle:
        # 宽面板：标题居左，副标题作为干净胶囊居右
        ax.text(
            title_x,
            header_mid_y,
            title or "Panel",
            transform=ax.transAxes,
            fontsize=title_fs,
            fontweight="bold",
            color=colors["accent"],
            va="center",
            ha="left",
            zorder=4,
            clip_on=True,
        )
        ax.text(
            1.0 - pad_x,
            header_mid_y,
            inline_subtitle,
            transform=ax.transAxes,
            fontsize=subtitle_fs,
            color=colors["muted"],
            va="center",
            ha="right",
            bbox={
                "boxstyle": "round,pad=0.25,rounding_size=0.25",
                "facecolor": "#FFFFFF",
                "edgecolor": colors["border"],
                "linewidth": 0.65,
            },
            zorder=4,
            clip_on=True,
        )
    else:
        title_avail_in = (0.96 - title_x) * panel_w_in
        title_max_units = max(12.0, (title_avail_in * 72.0) / (title_fs * 0.62))
        title_lines = _wrap_cjk(title or "Panel", title_max_units)[:2]
        ax.text(
            title_x,
            header_mid_y,
            "\n".join(title_lines),
            transform=ax.transAxes,
            fontsize=title_fs if len(title_lines) == 1 else title_fs - 0.7,
            fontweight="bold",
            color=colors["accent"],
            va="center",
            ha="left",
            linespacing=1.12,
            zorder=4,
            clip_on=True,
        )

    return header_y0


def _draw_vector_flow_vertical(
    ax,
    layers: list[list[dict[str, Any]]],
    edges: list[dict[str, Any]],
    y_top: float,
    y_bottom: float,
    colors: dict[str, str],
    panel_w_in: float,
    panel_h_in: float,
    node_fs: float,
) -> None:
    """纵向矢量流程图。"""
    n_layers = len(layers)
    avail_h = max(0.18, y_top - y_bottom)
    edge_fs = max(6.0, node_fs - 1.2)

    line_h_norm = (node_fs * 1.42 / 72.0) / max(panel_h_in, 1.0)
    pad_y_norm = (10.0 / 72.0) / max(panel_h_in, 1.0)

    layer_wrapped: list[list[list[str]]] = []
    layer_heights: list[float] = []
    for layer in layers:
        cols = len(layer)
        box_w_norm = 0.86 if cols == 1 else 0.43
        box_w_in = box_w_norm * panel_w_in
        usable_pt = max(40.0, (box_w_in * 72.0) - 18.0)
        max_units = max(10.0, usable_pt / (node_fs * 0.57))

        wrapped_layer: list[list[str]] = []
        max_lines = 1
        for nd in layer:
            lines = _wrap_cjk(str(nd.get("label") or ""), max_units)
            wrapped_layer.append(lines)
            max_lines = max(max_lines, len(lines))
        layer_wrapped.append(wrapped_layer)
        layer_heights.append(max_lines * line_h_norm + pad_y_norm * 2.0)

    node_layer_idx: dict[str, int] = {}
    for li, layer in enumerate(layers):
        for nd in layer:
            node_layer_idx[str(nd["id"])] = li

    gap_has_label = [False] * max(0, n_layers - 1)
    for e in edges:
        u = str(e.get("from") or e.get("source") or "")
        v = str(e.get("to") or e.get("target") or "")
        lbl = str(e.get("label") or "").strip()
        if lbl and u in node_layer_idx and v in node_layer_idx:
            lo = min(node_layer_idx[u], node_layer_idx[v])
            if 0 <= lo < len(gap_has_label):
                gap_has_label[lo] = True

    min_gap_plain = (17.0 / 72.0) / max(panel_h_in, 1.0)
    min_gap_label = (32.0 / 72.0) / max(panel_h_in, 1.0)
    gap_weights = [1.75 if has_lbl else 1.0 for has_lbl in gap_has_label]
    min_gaps = [min_gap_label if has_lbl else min_gap_plain for has_lbl in gap_has_label]

    total_boxes_h = sum(layer_heights)
    total_min_gaps = sum(min_gaps)

    if total_boxes_h + total_min_gaps > avail_h:
        scale = avail_h / max(total_boxes_h + total_min_gaps, 1e-6)
        layer_heights = [h * scale for h in layer_heights]
        gaps = [g * scale for g in min_gaps]
        top_offset = 0.0
    else:
        rem = avail_h - total_boxes_h
        max_gap_sum = sum(g * 2.1 for g in min_gaps)
        used_gap_sum = min(rem, max_gap_sum) if gap_weights else 0.0
        w_sum = sum(gap_weights) or 1.0
        gaps = [used_gap_sum * (w / w_sum) for w in gap_weights]
        leftover = max(0.0, avail_h - total_boxes_h - sum(gaps))
        top_offset = leftover * 0.35

    anchors: dict[str, dict[str, float]] = {}
    cur_y = y_top - top_offset

    for li, (layer, wrapped_layer, box_h) in enumerate(zip(layers, layer_wrapped, layer_heights)):
        cols = len(layer)
        box_w = 0.86 if cols == 1 else 0.43
        centers_x = [0.50] if cols == 1 else [0.265, 0.735]
        y_bot = cur_y - box_h
        y_mid = (cur_y + y_bot) / 2.0

        for ci, (nd, lines) in enumerate(zip(layer, wrapped_layer)):
            cx = centers_x[ci]
            x0 = cx - box_w / 2.0
            role = str(nd.get("role") or "process").lower()
            shape = str(nd.get("shape") or "").lower()
            is_terminal = role == "start_end" or shape in ("oval", "ellipse")
            is_decision = role == "decision" or shape == "diamond"

            if not is_decision:
                r_size = min(0.032, box_h * 0.42) if is_terminal else min(0.016, box_h * 0.22)
                ax.add_patch(
                    FancyBboxPatch(
                        (x0 + 0.005, y_bot - 0.005),
                        box_w,
                        box_h,
                        boxstyle=f"round,pad=0,rounding_size={r_size}",
                        linewidth=0,
                        facecolor="#000000",
                        alpha=0.045,
                        transform=ax.transAxes,
                        zorder=2,
                    )
                )

            if is_decision:
                pts = [(cx, cur_y), (x0 + box_w, y_mid), (cx, y_bot), (x0, y_mid)]
                ax.add_patch(
                    Polygon(
                        pts,
                        closed=True,
                        facecolor=colors["callout_bg"],
                        edgecolor=colors["accent"],
                        linewidth=1.1,
                        transform=ax.transAxes,
                        zorder=3,
                    )
                )
            elif is_terminal:
                r_size = min(0.034, box_h * 0.45)
                ax.add_patch(
                    FancyBboxPatch(
                        (x0, y_bot),
                        box_w,
                        box_h,
                        boxstyle=f"round,pad=0,rounding_size={r_size}",
                        linewidth=1.25,
                        edgecolor=colors["accent"],
                        facecolor=colors["start_fill"],
                        transform=ax.transAxes,
                        zorder=3,
                    )
                )
            else:
                r_size = min(0.016, box_h * 0.22)
                ax.add_patch(
                    FancyBboxPatch(
                        (x0, y_bot),
                        box_w,
                        box_h,
                        boxstyle=f"round,pad=0,rounding_size={r_size}",
                        linewidth=0.95,
                        edgecolor=colors["node_border"],
                        facecolor=colors["node_fill"],
                        transform=ax.transAxes,
                        zorder=3,
                    )
                )
                bar_w = min(0.016, 0.045 / max(panel_w_in, 1.0))
                bar_pad_y = box_h * 0.16
                ax.add_patch(
                    FancyBboxPatch(
                        (x0 + 0.014, y_bot + bar_pad_y),
                        bar_w,
                        box_h - bar_pad_y * 2.0,
                        boxstyle="round,pad=0,rounding_size=0.005",
                        linewidth=0,
                        facecolor=colors["accent"],
                        transform=ax.transAxes,
                        zorder=4,
                    )
                )

            text_x = cx + (0.010 if (not is_terminal and not is_decision and cols == 1) else 0.0)
            ax.text(
                text_x,
                y_mid,
                "\n".join(lines),
                transform=ax.transAxes,
                fontsize=node_fs,
                fontweight="semibold" if is_terminal else "normal",
                color=colors["text"],
                ha="center",
                va="center",
                linespacing=1.28,
                zorder=5,
                clip_on=True,
            )

            anchors[str(nd["id"])] = {"cx": cx, "top": cur_y, "bottom": y_bot, "mid": y_mid}

        cur_y = y_bot - (gaps[li] if li < len(gaps) else 0.0)

    for e in edges:
        u = str(e.get("from") or e.get("source") or "")
        v = str(e.get("to") or e.get("target") or "")
        if u not in anchors or v not in anchors:
            continue
        au, av = anchors[u], anchors[v]
        x1, y1 = au["cx"], au["bottom"]
        x2, y2 = av["cx"], av["top"]
        rad = 0.0 if abs(x1 - x2) < 0.02 else (0.14 if x2 > x1 else -0.14)
        ax.add_patch(
            FancyArrowPatch(
                (x1, y1 - 0.003),
                (x2, y2 + 0.004),
                transform=ax.transAxes,
                arrowstyle="-|>,head_length=4.8,head_width=2.8",
                connectionstyle=f"arc3,rad={rad}",
                color=colors["accent"],
                linewidth=1.15,
                alpha=0.88,
                zorder=4,
            )
        )
        lbl = str(e.get("label") or "").strip()
        if lbl:
            ax.text(
                (x1 + x2) / 2.0,
                (y1 + y2) / 2.0,
                "\n".join(_wrap_cjk(lbl, 16)),
                transform=ax.transAxes,
                fontsize=edge_fs,
                color=colors["accent"],
                fontweight="medium",
                ha="center",
                va="center",
                linespacing=1.15,
                bbox={
                    "boxstyle": "round,pad=0.22,rounding_size=0.35",
                    "facecolor": colors["pill_bg"],
                    "edgecolor": colors["node_border"],
                    "linewidth": 0.75,
                },
                zorder=6,
                clip_on=True,
            )


def _draw_vector_flow_horizontal(
    ax,
    layers: list[list[dict[str, Any]]],
    edges: list[dict[str, Any]],
    y_top: float,
    y_bottom: float,
    colors: dict[str, str],
    panel_w_in: float,
    panel_h_in: float,
    node_fs: float,
) -> None:
    """横向泳道矢量流程图（从左到右推进，适合时间轴/双通道机制对比）。"""
    n_cols = len(layers)
    edge_fs = max(6.2, node_fs - 1.1)

    node_col_idx: dict[str, int] = {}
    for ci, layer in enumerate(layers):
        for nd in layer:
            node_col_idx[str(nd["id"])] = ci

    gap_has_label = [False] * max(0, n_cols - 1)
    for e in edges:
        u = str(e.get("from") or e.get("source") or "")
        v = str(e.get("to") or e.get("target") or "")
        lbl = str(e.get("label") or "").strip()
        if lbl and u in node_col_idx and v in node_col_idx:
            lo = min(node_col_idx[u], node_col_idx[v])
            if 0 <= lo < len(gap_has_label):
                gap_has_label[lo] = True

    margin_x = 0.025
    usable_w = 1.0 - margin_x * 2.0
    gap_plain = 0.042
    gap_label = 0.095
    gaps = [gap_label if has_lbl else gap_plain for has_lbl in gap_has_label]
    total_gaps = sum(gaps)
    col_w = (usable_w - total_gaps) / max(n_cols, 1)

    avail_h = max(0.25, y_top - y_bottom)
    mid_y = (y_top + y_bottom) / 2.0
    box_w_in = col_w * panel_w_in
    max_units = max(10.0, ((box_w_in * 72.0) - 16.0) / (node_fs * 0.56))

    anchors: dict[str, dict[str, float]] = {}
    cur_x = margin_x

    for ci, layer in enumerate(layers):
        rows = len(layer)
        box_h = min(avail_h * 0.78, 0.56) if rows == 1 else avail_h * 0.43
        centers_y = [mid_y] if rows == 1 else [mid_y + avail_h * 0.24, mid_y - avail_h * 0.24]

        for ri, nd in enumerate(layer):
            cy = centers_y[ri]
            y0 = cy - box_h / 2.0
            role = str(nd.get("role") or "process").lower()
            shape = str(nd.get("shape") or "").lower()
            is_terminal = role == "start_end" or shape in ("oval", "ellipse")

            r_size = min(0.05, box_h * 0.32) if is_terminal else min(0.025, box_h * 0.18)
            # 柔和阴影
            ax.add_patch(
                FancyBboxPatch(
                    (cur_x + 0.003, y0 - 0.012),
                    col_w,
                    box_h,
                    boxstyle=f"round,pad=0,rounding_size={r_size}",
                    linewidth=0,
                    facecolor="#000000",
                    alpha=0.045,
                    transform=ax.transAxes,
                    zorder=2,
                )
            )
            ax.add_patch(
                FancyBboxPatch(
                    (cur_x, y0),
                    col_w,
                    box_h,
                    boxstyle=f"round,pad=0,rounding_size={r_size}",
                    linewidth=1.25 if is_terminal else 0.95,
                    edgecolor=colors["accent"] if is_terminal else colors["node_border"],
                    facecolor=colors["start_fill"] if is_terminal else colors["node_fill"],
                    transform=ax.transAxes,
                    zorder=3,
                )
            )
            if not is_terminal:
                # 顶部精致色条（横向卡片更利落）
                ax.add_patch(
                    FancyBboxPatch(
                        (cur_x + col_w * 0.12, y0 + box_h - 0.032),
                        col_w * 0.76,
                        0.024,
                        boxstyle="round,pad=0,rounding_size=0.01",
                        linewidth=0,
                        facecolor=colors["accent"],
                        alpha=0.82,
                        transform=ax.transAxes,
                        zorder=4,
                    )
                )

            lines = _wrap_cjk(str(nd.get("label") or ""), max_units)
            ax.text(
                cur_x + col_w / 2.0,
                cy - (0.01 if not is_terminal else 0.0),
                "\n".join(lines),
                transform=ax.transAxes,
                fontsize=node_fs,
                fontweight="semibold" if is_terminal else "normal",
                color=colors["text"],
                ha="center",
                va="center",
                linespacing=1.28,
                zorder=5,
                clip_on=True,
            )

            anchors[str(nd["id"])] = {
                "left": cur_x,
                "right": cur_x + col_w,
                "cy": cy,
            }

        cur_x += col_w + (gaps[ci] if ci < len(gaps) else 0.0)

    for e in edges:
        u = str(e.get("from") or e.get("source") or "")
        v = str(e.get("to") or e.get("target") or "")
        if u not in anchors or v not in anchors:
            continue
        au, av = anchors[u], anchors[v]
        x1, y1 = au["right"], au["cy"]
        x2, y2 = av["left"], av["cy"]
        ax.add_patch(
            FancyArrowPatch(
                (x1 + 0.003, y1),
                (x2 - 0.004, y2),
                transform=ax.transAxes,
                arrowstyle="-|>,head_length=5.2,head_width=3.0",
                color=colors["accent"],
                linewidth=1.3,
                alpha=0.9,
                zorder=4,
            )
        )
        lbl = str(e.get("label") or "").strip()
        if lbl:
            mx = (x1 + x2) / 2.0
            my = (y1 + y2) / 2.0 + 0.19
            ax.text(
                mx,
                my,
                "\n".join(_wrap_cjk(lbl, 14)),
                transform=ax.transAxes,
                fontsize=edge_fs,
                color=colors["accent"],
                fontweight="semibold",
                ha="center",
                va="center",
                linespacing=1.15,
                bbox={
                    "boxstyle": "round,pad=0.22,rounding_size=0.35",
                    "facecolor": colors["pill_bg"],
                    "edgecolor": colors["node_border"],
                    "linewidth": 0.75,
                },
                zorder=6,
                clip_on=True,
            )


def _draw_synthesis_cards(
    ax,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    y_top: float,
    y_bottom: float,
    colors: dict[str, str],
    panel_w_in: float,
    node_fs: float,
) -> None:
    """底部全宽综合区：把 2–4 个要点画成带编号角标与标题分层的横向并列卡片。"""
    n = len(nodes)
    if n == 0:
        return
    margin_x = 0.024
    gap = 0.026
    card_w = (1.0 - margin_x * 2.0 - gap * (n - 1)) / n
    avail_h = max(0.32, y_top - y_bottom)
    card_h = avail_h * 0.84
    y0 = y_bottom + (avail_h - card_h) / 2.0
    card_w_in = card_w * panel_w_in
    max_units = max(12.0, ((card_w_in * 72.0) - 22.0) / (node_fs * 0.56))

    has_edge_labels = any(str(e.get("label") or "").strip() for e in edges)

    for idx, nd in enumerate(nodes):
        x0 = margin_x + idx * (card_w + gap)
        raw_label = str(nd.get("label") or "").strip()

        # 自动按「：」或「:」拆出卡片小标题与正文，视觉层次瞬间拉满
        head = ""
        body = raw_label
        for sep in ("：", ":"):
            if sep in raw_label:
                h_part, b_part = raw_label.split(sep, 1)
                if 1 <= len(h_part.strip()) <= 12 and b_part.strip():
                    head = h_part.strip()
                    body = b_part.strip()
                    break

        # 卡片底影 + 圆角白卡 + 顶部色带
        ax.add_patch(
            FancyBboxPatch(
                (x0 + 0.003, y0 - 0.012),
                card_w,
                card_h,
                boxstyle="round,pad=0,rounding_size=0.024",
                linewidth=0,
                facecolor="#000000",
                alpha=0.045,
                transform=ax.transAxes,
                zorder=2,
            )
        )
        ax.add_patch(
            FancyBboxPatch(
                (x0, y0),
                card_w,
                card_h,
                boxstyle="round,pad=0,rounding_size=0.024",
                linewidth=1.0,
                edgecolor=colors["node_border"],
                facecolor=colors["node_fill"],
                transform=ax.transAxes,
                zorder=3,
            )
        )
        # 左侧竖色条
        ax.add_patch(
            FancyBboxPatch(
                (x0 + 0.008, y0 + card_h * 0.14),
                0.008,
                card_h * 0.72,
                boxstyle="round,pad=0,rounding_size=0.004",
                linewidth=0,
                facecolor=colors["accent"],
                transform=ax.transAxes,
                zorder=4,
            )
        )

        # 编号小圆标 01 / 02 / 03
        num_x = x0 + 0.028
        if head:
            head_y = y0 + card_h * 0.72
            ax.text(
                num_x,
                head_y,
                f"{idx + 1:02d}",
                transform=ax.transAxes,
                fontsize=node_fs - 0.8,
                fontweight="bold",
                color="#FFFFFF",
                ha="left",
                va="center",
                bbox={
                    "boxstyle": "round,pad=0.22,rounding_size=0.25",
                    "facecolor": colors["accent"],
                    "edgecolor": "none",
                },
                zorder=5,
            )
            ax.text(
                num_x + 0.036,
                head_y,
                head,
                transform=ax.transAxes,
                fontsize=node_fs + 0.4,
                fontweight="bold",
                color=colors["accent"],
                ha="left",
                va="center",
                zorder=5,
                clip_on=True,
            )
            body_lines = _wrap_cjk(body, max_units)
            ax.text(
                num_x,
                y0 + card_h * 0.34,
                "\n".join(body_lines),
                transform=ax.transAxes,
                fontsize=node_fs - 0.2,
                color=colors["text"],
                ha="left",
                va="center",
                linespacing=1.32,
                zorder=5,
                clip_on=True,
            )
        else:
            body_lines = _wrap_cjk(body, max_units)
            ax.text(
                x0 + card_w / 2.0 + 0.006,
                y0 + card_h * 0.50,
                "\n".join(body_lines),
                transform=ax.transAxes,
                fontsize=node_fs,
                color=colors["text"],
                ha="center",
                va="center",
                linespacing=1.30,
                zorder=5,
                clip_on=True,
            )

        # 若边带标签或明确是顺序流程，在卡间补轻量箭头
        if has_edge_labels and idx < n - 1:
            ax.add_patch(
                FancyArrowPatch(
                    (x0 + card_w + 0.002, y0 + card_h / 2.0),
                    (x0 + card_w + gap - 0.002, y0 + card_h / 2.0),
                    transform=ax.transAxes,
                    arrowstyle="-|>,head_length=4.0,head_width=2.4",
                    color=colors["accent"],
                    linewidth=1.1,
                    zorder=5,
                )
            )


def _draw_panel_vertical(
    ax,
    panel: dict[str, Any],
    colors: dict[str, str],
    preset: str,
    tmp_dir: str,
    panel_w_in: float,
    panel_h_in: float,
    n_cols: int,
) -> None:
    title_fs = 8.4 if n_cols >= 3 else 9.0
    text_fs = 6.9 if n_cols >= 3 else 7.4
    node_fs = 7.6 if n_cols >= 3 else 8.2

    header_y0 = _draw_panel_shell(ax, panel, colors, panel_w_in, panel_h_in, title_fs)
    y = header_y0 - 0.024
    footnote = str(panel.get("footnote") or "").strip()
    bottom_limit = 0.068 if footnote else 0.036

    blocks = panel.get("blocks") or []
    text_max_units = max(14.0, ((panel_w_in * 0.88 * 72.0) - 10.0) / (text_fs * 0.56))
    line_step_text = (text_fs * 1.48 / 72.0) / max(panel_h_in, 1.0)

    for b_idx, block in enumerate(blocks):
        if y < bottom_limit + 0.04:
            break
        btype = str(block.get("type") or "text").lower()

        if btype == "text":
            text = str(block.get("content") or block.get("text") or "").strip()
            if text:
                lines = _wrap_cjk(text, text_max_units)
                box_h = len(lines) * line_step_text + 0.022
                ax.add_patch(
                    FancyBboxPatch(
                        (0.055, y - box_h),
                        0.89,
                        box_h,
                        boxstyle="round,pad=0,rounding_size=0.012",
                        linewidth=0.6,
                        edgecolor=colors["border"],
                        facecolor="#FFFFFF",
                        alpha=0.88,
                        transform=ax.transAxes,
                        zorder=2,
                    )
                )
                ax.text(
                    0.082,
                    y - box_h / 2.0,
                    "\n".join(lines),
                    transform=ax.transAxes,
                    fontsize=text_fs,
                    color=colors["muted"],
                    va="center",
                    ha="left",
                    linespacing=1.32,
                    zorder=3,
                    clip_on=True,
                )
                y -= box_h + 0.024

        elif btype == "callout":
            text = str(block.get("content") or block.get("text") or "").strip()
            lines = _wrap_cjk(text, text_max_units - 2.0)
            h = 0.028 + line_step_text * max(len(lines), 1)
            ax.add_patch(
                FancyBboxPatch(
                    (0.055, y - h),
                    0.89,
                    h,
                    boxstyle="round,pad=0,rounding_size=0.014",
                    linewidth=0.9,
                    edgecolor=colors["accent"],
                    facecolor=colors["callout_bg"],
                    transform=ax.transAxes,
                    zorder=2,
                )
            )
            ax.text(
                0.085,
                y - h / 2.0,
                "\n".join(lines),
                transform=ax.transAxes,
                fontsize=text_fs,
                color=colors["text"],
                va="center",
                ha="left",
                linespacing=1.28,
                zorder=3,
                clip_on=True,
            )
            y -= h + 0.024

        elif btype == "image":
            path = str(block.get("path") or block.get("image_path") or "")
            caption = str(block.get("caption") or "")
            if path and os.path.isfile(path):
                try:
                    img = Image.open(path).convert("RGBA")
                    h = float(block.get("height") or 0.34)
                    h = max(0.16, min(h, y - bottom_limit - (0.04 if caption else 0.01)))
                    ax_img = ax.inset_axes([0.07, y - h, 0.86, h])
                    ax_img.imshow(img, interpolation="lanczos")
                    ax_img.axis("off")
                    y -= h + 0.014
                    if caption:
                        ax.text(0.5, y, caption, transform=ax.transAxes, fontsize=6.2, color=colors["muted"], ha="center", va="top", clip_on=True)
                        y -= 0.032
                except Exception:
                    ax.text(0.06, y, f"[image missing: {os.path.basename(path)}]", transform=ax.transAxes, fontsize=6.5, color=colors["footnote"], va="top")
                    y -= 0.045
            else:
                h = 0.16
                ax.add_patch(FancyBboxPatch((0.08, y - h), 0.84, h, boxstyle="round,pad=0,rounding_size=0.012", linewidth=0.7, linestyle=(0, (2, 2)), edgecolor=colors["border"], facecolor="#FAFAFA", transform=ax.transAxes))
                ax.text(0.5, y - h / 2.0, "Upload figure asset", transform=ax.transAxes, fontsize=6.5, color=colors["muted"], ha="center", va="center", style="italic")
                y -= h + 0.03

        elif btype == "molecule":
            smiles = escape_html(str(block.get("smiles") or ""))
            mlabel = escape_html(str(block.get("label") or "molecule"))
            ax.text(0.06, y, f"{mlabel}" + (f"  ·  {smiles}" if smiles else ""), transform=ax.transAxes, fontsize=6.5, color=colors["muted"], va="top", family="monospace", clip_on=True)
            y -= 0.055

        elif btype in ("flow_subgraph", "flow"):
            nodes = block.get("nodes") or []
            edges = block.get("edges") or []
            has_later = b_idx < len(blocks) - 1
            flow_bottom = bottom_limit + (0.12 if has_later else 0.01)
            layers = _compute_flow_layers(nodes, edges)
            if layers:
                _draw_vector_flow_vertical(ax, layers, edges, y, flow_bottom, colors, panel_w_in, panel_h_in, node_fs)
                y = flow_bottom - 0.02
            else:
                flow_png = _render_flow_subgraph_graphviz(block, preset, colors["accent"], tmp_dir)
                h = max(0.24, y - flow_bottom)
                if flow_png and os.path.isfile(flow_png):
                    img = Image.open(flow_png).convert("RGBA")
                    ax_img = ax.inset_axes([0.04, y - h, 0.92, h])
                    ax_img.imshow(img, interpolation="lanczos")
                    ax_img.axis("off")
                    y -= h + 0.02
                else:
                    ax.text(0.06, y, "[flow subgraph]", transform=ax.transAxes, fontsize=6.5, color=colors["muted"], va="top")
                    y -= 0.045
        else:
            y -= 0.015

    if footnote:
        fn_lines = _wrap_cjk(footnote, text_max_units + 4.0)[:2]
        ax.text(0.055, 0.024, "\n".join(fn_lines), transform=ax.transAxes, fontsize=6.0, color=colors["footnote"], va="bottom", ha="left", style="italic", clip_on=True)


def _draw_panel_wide(
    ax,
    panel: dict[str, Any],
    colors: dict[str, str],
    panel_w_in: float,
    panel_h_in: float,
    mode: str = "horizontal_flow",
) -> None:
    """宽幅面板：顶栏内联副标题 + 横向泳道流程（horizontal_flow）或并列要点卡片（synthesis_cards）。"""
    title_fs = 8.9
    subtitle_fs = 7.0
    node_fs = 7.9

    subtitles: list[str] = []
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    for b in panel.get("blocks") or []:
        bt = str(b.get("type") or "text").lower()
        if bt in ("text", "callout"):
            t = str(b.get("content") or b.get("text") or "").strip()
            if t:
                subtitles.append(t)
        elif bt in ("flow_subgraph", "flow"):
            nodes = b.get("nodes") or []
            edges = b.get("edges") or []

    inline_sub = " · ".join(subtitles)
    header_y0 = _draw_panel_shell(
        ax,
        panel,
        colors,
        panel_w_in,
        panel_h_in,
        title_fs,
        inline_subtitle=inline_sub,
        subtitle_fs=subtitle_fs,
    )
    y_top = header_y0 - 0.03
    y_bottom = 0.05

    if mode == "synthesis_cards" and 2 <= len(nodes) <= 4:
        _draw_synthesis_cards(ax, nodes, edges, y_top, y_bottom, colors, panel_w_in, node_fs)
    else:
        layers = _compute_flow_layers(nodes, edges)
        if layers:
            _draw_vector_flow_horizontal(ax, layers, edges, y_top, y_bottom, colors, panel_w_in, panel_h_in, node_fs)


def _estimate_panel_height_in(
    panel: dict[str, Any],
    panel_w_in: float,
    node_fs: float,
    text_fs: float,
) -> float:
    h = 0.56
    blocks = panel.get("blocks") or []
    text_max_units = max(14.0, ((panel_w_in * 0.88 * 72.0) - 10.0) / (text_fs * 0.56))

    for block in blocks:
        btype = str(block.get("type") or "text").lower()
        if btype == "text":
            txt = str(block.get("content") or block.get("text") or "").strip()
            if txt:
                h += len(_wrap_cjk(txt, text_max_units)) * (text_fs * 1.45 / 72.0) + 0.16
        elif btype == "callout":
            txt = str(block.get("content") or block.get("text") or "").strip()
            h += len(_wrap_cjk(txt, text_max_units - 2.0)) * (text_fs * 1.4 / 72.0) + 0.24
        elif btype in ("flow_subgraph", "flow"):
            nodes = block.get("nodes") or []
            edges = block.get("edges") or []
            layers = _compute_flow_layers(nodes, edges)
            if layers:
                edge_has_lbl = any(str(e.get("label") or "").strip() for e in edges)
                for layer in layers:
                    cols = len(layer)
                    box_w_in = panel_w_in * (0.86 if cols == 1 else 0.43)
                    max_u = max(10.0, ((box_w_in * 72.0) - 18.0) / (node_fs * 0.57))
                    max_l = max(len(_wrap_cjk(str(nd.get("label") or ""), max_u)) for nd in layer)
                    h += max_l * (node_fs * 1.42 / 72.0) + 0.28
                h += max(0, len(layers) - 1) * (0.36 if edge_has_lbl else 0.28) + 0.18
            else:
                h += 2.2
        elif btype == "image":
            h += 1.65
        elif btype == "molecule":
            h += 0.35

    if str(panel.get("footnote") or "").strip():
        h += 0.24
    return h


def compose_mechanism_panel(config: dict[str, Any], output_path: str) -> dict[str, Any]:
    apply_cjk_font_rcparams()
    preset = str(config.get("preset") or "nature").lower()
    if preset not in PANEL_PALETTES:
        preset = "nature"
    palette_list = PANEL_PALETTES[preset]
    panels = config.get("panels") or []
    if not panels:
        raise ValueError("至少需要一个 panel")

    from plot_style import journal_fig_width_inch  # noqa: E402

    n = len(panels)
    layout = _resolve_panel_layout(config, panels)
    preset_key = "agr_journal" if preset == "agr_journal" else "nature"
    dpi = int(config.get("dpi") or (600 if preset == "print_bw" else 400))
    title = escape_html(str(config.get("title") or "").strip())
    title_color = "#17212B" if preset != "print_bw" else "#111111"

    with tempfile.TemporaryDirectory() as tmp_dir:
        if layout == "tracks":
            # 横向双泳道 + 底部综合卡片带
            fig_w = float(config.get("fig_width") or (journal_fig_width_inch(preset_key, 2) * 1.22))
            fig_h = float(config.get("fig_height") or 5.15)
            fig = plt.figure(figsize=(fig_w, fig_h), dpi=100)
            top = 0.91 if title else 0.975
            # 3 个横幅区域 + 泳道 (b)→(c) 之间的汇合箭头留白
            h_track = (top - 0.03) * 0.305
            h_synth = (top - 0.03) * 0.315
            gap_ab = 0.022
            gap_bc = 0.052

            y_a = top - h_track
            y_b = y_a - gap_ab - h_track
            y_c = max(0.022, y_b - gap_bc - h_synth)

            ax_a = fig.add_axes([0.02, y_a, 0.96, h_track])
            ax_b = fig.add_axes([0.02, y_b, 0.96, h_track])
            ax_c = fig.add_axes([0.02, y_c, 0.96, h_synth])

            _draw_panel_wide(ax_a, panels[0], palette_list[0], fig_w * 0.96, fig_h * h_track, mode="horizontal_flow")
            _draw_panel_wide(ax_b, panels[1], palette_list[1], fig_w * 0.96, fig_h * h_track, mode="horizontal_flow")
            _draw_panel_wide(ax_c, panels[2], palette_list[2], fig_w * 0.96, fig_h * h_synth, mode="synthesis_cards")

            # 在 (b) 与 (c) 之间绘制跨栏汇合双箭头 + 轻量过渡提示
            arrow_y1 = y_b - 0.004
            arrow_y2 = y_c + h_synth + 0.004
            for fx, col in ((0.30, palette_list[0]["accent"]), (0.70, palette_list[1]["accent"])):
                fig.add_artist(
                    FancyArrowPatch(
                        (fx, arrow_y1),
                        (fx, arrow_y2),
                        transform=fig.transFigure,
                        arrowstyle="-|>,head_length=5.5,head_width=3.5",
                        color=col,
                        linewidth=1.5,
                        alpha=0.82,
                    )
                )

        elif layout == "converge":
            # 上排 (a)(b) 垂流 + 跨栏汇合箭头 → 下排全宽 (c) 卡片
            fig_w = float(config.get("fig_width") or (journal_fig_width_inch(preset_key, 2) * 1.18))
            half_w = fig_w * 0.468
            est_top = max(
                _estimate_panel_height_in(panels[0], half_w, 8.2, 7.3),
                _estimate_panel_height_in(panels[1], half_w, 8.2, 7.3),
            )
            fig_h = float(config.get("fig_height") or max(5.2, min(est_top + 1.85, 6.2)))
            fig = plt.figure(figsize=(fig_w, fig_h), dpi=100)

            top = 0.915 if title else 0.975
            h_bot = 0.275
            gap_mid = 0.048
            h_top = top - h_bot - gap_mid - 0.025
            y_top = top - h_top
            y_bot = 0.025

            ax_a = fig.add_axes([0.02, y_top, 0.468, h_top])
            ax_b = fig.add_axes([0.512, y_top, 0.468, h_top])
            ax_c = fig.add_axes([0.02, y_bot, 0.96, h_bot])

            _draw_panel_vertical(ax_a, panels[0], palette_list[0], preset, tmp_dir, fig_w * 0.468, fig_h * h_top, 2)
            _draw_panel_vertical(ax_b, panels[1], palette_list[1], preset, tmp_dir, fig_w * 0.468, fig_h * h_top, 2)
            _draw_panel_wide(ax_c, panels[2], palette_list[2], fig_w * 0.96, fig_h * h_bot, mode="synthesis_cards")

            # 两条跨栏斜向汇合箭头指向底部综合区
            arr_y1 = y_top - 0.004
            arr_y2 = y_bot + h_bot + 0.004
            for x_start, x_end, col in (
                (0.254, 0.42, palette_list[0]["accent"]),
                (0.746, 0.58, palette_list[1]["accent"]),
            ):
                fig.add_artist(
                    FancyArrowPatch(
                        (x_start, arr_y1),
                        (x_end, arr_y2),
                        transform=fig.transFigure,
                        arrowstyle="-|>,head_length=5.5,head_width=3.5",
                        color=col,
                        linewidth=1.5,
                        alpha=0.82,
                    )
                )

        elif layout == "asymmetric":
            # 左侧核心主路径 (45%) + 右侧上下双横向分面 (52%)
            fig_w = float(config.get("fig_width") or (journal_fig_width_inch(preset_key, 2) * 1.22))
            fig_h = float(config.get("fig_height") or 4.8)
            fig = plt.figure(figsize=(fig_w, fig_h), dpi=100)

            top = 0.91 if title else 0.975
            full_h = top - 0.028
            gap_r = 0.032
            half_h = (full_h - gap_r) / 2.0

            ax_a = fig.add_axes([0.02, 0.028, 0.42, full_h])
            ax_b = fig.add_axes([0.465, 0.028 + half_h + gap_r, 0.515, half_h])
            ax_c = fig.add_axes([0.465, 0.028, 0.515, half_h])

            _draw_panel_vertical(ax_a, panels[0], palette_list[0], preset, tmp_dir, fig_w * 0.42, fig_h * full_h, 2)
            _draw_panel_wide(ax_b, panels[1], palette_list[1], fig_w * 0.515, fig_h * half_h, mode="horizontal_flow")
            _draw_panel_wide(ax_c, panels[2], palette_list[2], fig_w * 0.515, fig_h * half_h, mode="synthesis_cards")

        else:
            # 经典并列栏 (columns)
            if config.get("fig_width"):
                fig_w = float(config["fig_width"])
            elif n <= 1:
                fig_w = journal_fig_width_inch(preset_key, 1) * 1.15
            elif n == 2:
                fig_w = journal_fig_width_inch(preset_key, 2)
            else:
                fig_w = journal_fig_width_inch(preset_key, 2) * 1.18

            wspace = 0.055 if n >= 2 else 0.0
            panel_w_in = (fig_w * 0.96) / max(n + (n - 1) * wspace, 1.0)
            node_fs = 7.6 if n >= 3 else 8.3
            text_fs = 6.9 if n >= 3 else 7.5

            if config.get("fig_height"):
                fig_h = float(config["fig_height"])
            else:
                est = max(_estimate_panel_height_in(p, panel_w_in, node_fs, text_fs) for p in panels)
                title_extra = 0.36 if title else 0.10
                fig_h = max(3.6, min(est + title_extra, 5.8))

            fig, axes = plt.subplots(1, n, figsize=(fig_w, fig_h), dpi=100)
            if n == 1:
                axes = [axes]

            top_margin = 0.905 if title else 0.975
            bottom_margin = 0.025
            panel_h_in = fig_h * (top_margin - bottom_margin)

            for idx, (ax, panel) in enumerate(zip(axes, panels)):
                colors = palette_list[idx % len(palette_list)]
                _draw_panel_vertical(ax, panel, colors, preset, tmp_dir, panel_w_in, panel_h_in, n)

            fig.subplots_adjust(
                left=0.02,
                right=0.98,
                top=top_margin,
                bottom=bottom_margin,
                wspace=wspace,
            )

        if title:
            fig.suptitle(title, fontsize=10.5, fontweight="bold", color=title_color, y=0.975)

        os.makedirs(os.path.dirname(os.path.abspath(output_path)) or ".", exist_ok=True)
        fig.savefig(output_path, dpi=dpi, bbox_inches="tight", facecolor="white", pad_inches=0.08)
        stem = os.path.splitext(output_path)[0]
        outputs = {"png": output_path}
        for fmt in ("svg", "pdf"):
            alt = f"{stem}.{fmt}"
            try:
                fig.savefig(alt, dpi=dpi, bbox_inches="tight", facecolor="white", pad_inches=0.08)
                outputs[fmt] = alt
            except Exception:
                pass
        plt.close(fig)

    return {"outputs": outputs, "n_panels": n, "preset": preset, "panel_layout": layout}


def main() -> None:
    parser = argparse.ArgumentParser(description="Mechanism multi-panel composer")
    parser.add_argument("--config", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    with open(args.config, "r", encoding="utf-8-sig") as f:
        config = json.load(f)

    try:
        meta = compose_mechanism_panel(config, args.output)
        print(json.dumps({"status": "ok", "output": args.output, **meta}, ensure_ascii=False))
    except Exception as e:
        import traceback

        print(
            json.dumps(
                {"status": "error", "message": str(e), "traceback": traceback.format_exc()},
                ensure_ascii=False,
            )
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
