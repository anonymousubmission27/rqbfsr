// Cytoscape elements, style and filters of the argument graphs.
//
// Two frames side by side, with no edge between them: the graph of the reviewers (one column per reviewer) and the graph
// of the meta-review. Each column has its stance and its own three criteria on top, then one block per message in time
// order (review, author responses, reply, ...): consecutive author responses share one block; in the review block the
// Strengths come first and the Weaknesses (everything not in its "Strengths:" field) start on a new row. Above the frames
// is Acceptance, the mean of the two halves. Stances and Acceptance are means, drawn with neutral lines.

import type { Core, ElementDefinition, NodeSingular } from "cytoscape";
import { ASPECTS, META, REVIEWERS_MEAN, criterionId, graphThreads, leakagesOf, msgWho, nodeId, ownerOf, parseTagged, scoreOf, shortScore, stanceId } from "./model";
import type { Chain } from "./chains";
import { polarityOf } from "./polarity";
import { semColor } from "./semantics";
import type { ColorBy, GraphEdge, GraphFilters, GraphIndex, NodeClass, Paper } from "./types";
import { DEFAULT_ASPECT_WEIGHTS, type AspectWeights, type MetaScore } from "./model";

const idsOf = (text: string, tid: string): string[] =>
  parseTagged(text).flatMap(x => (x.t === "ac" ? [nodeId(tid, x.ac)] : []));
/** The meta-review nodes in the index: its components, then its leakages on a row of their own. */
const metaGroups = (p: Paper, g: GraphIndex): string[][] => p.metareview
  ? [idsOf(p.metareview.text, p.metareview.tid).filter(id => g.node[id]), leakagesOf(p).map(l => l.id).filter(id => g.node[id])]
  : [];

/** Arguments per row in a block. */
const C = 7;
export function graphElements(p: Paper, g: GraphIndex): ElementDefinition[] {
  const DX = 86, DY = 54, W = (C - 1) * DX, COLW = W + 170, GAP = 80, SEP = 14;
  const Y = { acceptance: -470, mean: -215, stance: -60, criteria: 95, messages: 235 };
  const els: ElementDefinition[] = [];
  const placed = new Set<string>();
  /** Blocks of arguments on a grid; groups (string[][]) start each on a new row, a little apart from the previous one. */
  const block = (id: string, parent: string, label: string, list: string[] | string[][], x0: number, y0: number): number => {
    els.push({ data: { id, label, parent }, classes: "blk" });
    const groups = (Array.isArray(list[0]) ? list as string[][] : [list as string[]]).filter(gr => gr.length);
    let y = y0;
    groups.forEach((ids, k) => {
      if (k > 0) y += SEP;
      ids.forEach((nid, i) => {
        placed.add(nid);
        const n = g.node[nid];
        const pol = n.kind === "rev" ? polarityOf(p, nid) : null;
        els.push({
          data: { id: nid, label: n.label, parent: id },
          position: { x: x0 + (i % C) * DX, y: y + Math.floor(i / C) * DY },
          classes: `ac ${n.kind}${n.leak ? ` leak leak-${n.leak.polarity}` : ""}${g.out[nid] || g.inc[nid] ? "" : " iso"}`
            + (pol ? ` pol-${pol}` : ""),
        });
      });
      y += Math.ceil(ids.length / C) * DY;
    });
    return y - y0 + GAP;
  };
  const single = (id: string, x: number, y: number, parent?: string) => {
    if (!g.node[id]) return;
    placed.add(id);
    const n = g.node[id];
    els.push({ data: { id, label: n.label, ...(parent ? { parent } : {}) }, position: { x, y }, classes: `ac top ${n.kind}${id === REVIEWERS_MEAN ? " mean" : ""}` });
  };
  /** Stance and criteria on top of a column. */
  const head = (owner: string, x0: number, parent: string) => {
    const cx = x0 + W / 2;
    single(stanceId(owner), cx, Y.stance, parent);
    ASPECTS.forEach((a, k) => single(criterionId(owner, a), cx + (k - 1) * (W + 62) / 3, Y.criteria, parent));
  };

  // one column per reviewer in the index: a hidden one leaves no empty column
  const threads = graphThreads(p).filter(t => g.node[stanceId(ownerOf(t))] || t.messages.some(m => idsOf(m.text, m.tid).some(id => g.node[id])));
  if (threads.length) els.push({ data: { id: "pane:reviewers", label: "Graph of the reviewers" }, classes: `blk pane${g.node[stanceId(META)] ? "" : " solo"}` });
  threads.forEach((t, ci) => {
    const x0 = ci * COLW;
    head(ownerOf(t), x0, "pane:reviewers");
    let y = Y.messages;
    // only the messages with arguments in the index (none for the authors' messages when they are hidden);
    // consecutive messages of the same side go in one block
    const shown = t.messages.map(m => ({ m, ids: idsOf(m.text, m.tid).filter(id => g.node[id]) })).filter(x => x.ids.length);
    for (let k = 0; k < shown.length; k++) {
      const { m, ids } = shown[k];
      let e = k;
      while (e + 1 < shown.length && shown[e + 1].m.speaker === m.speaker) e++;
      const run = shown.slice(k, e + 1), many = run.length > 1, later = many ? run.slice(1).flatMap(x => x.ids) : [];
      if (m.turn === 0) {
        // the review first: the Strengths, then the Weaknesses (everything else) from a new row, then what the reviewer added
        const str = ids.filter(id => polarityOf(p, id) === "str"), weak = ids.filter(id => polarityOf(p, id) !== "str");
        y += block(`b:${t.i}:0`, "pane:reviewers", `${msgWho(t, m)}${many ? " and follow-up" : ""}`, [str, weak, later], x0, y);
      } else {
        const label = many
          ? `${t.name} · turns ${m.id_turno}–${run[run.length - 1].m.id_turno} · ${m.speaker === "author" ? `authors (${run.length} replies)` : `reviewer (${run.length} messages)`}`
          : msgWho(t, m);
        y += block(`b:${t.i}:${m.turn}`, "pane:reviewers", label, [...ids, ...later], x0, y);
      }
      k = e;
    }
  });
  const revW = Math.max(0, threads.length - 1) * COLW + W;
  single(REVIEWERS_MEAN, revW / 2, Y.mean, "pane:reviewers");
  const mx = threads.length ? threads.length * COLW + 190 : 0, hasMeta = !!g.node[stanceId(META)];
  if (hasMeta) {
    els.push({ data: { id: "pane:meta", label: "Graph of the meta-review" }, classes: "blk pane" });
    head(META, mx, "pane:meta");
    const mg = metaGroups(p, g);
    if (mg.flat().length) block("b:META", "pane:meta", "Meta-review", mg, mx, Y.messages);
  }
  single("Acceptance", hasMeta && threads.length ? (revW / 2 + mx + W / 2) / 2 : hasMeta ? mx + W / 2 : revW / 2, Y.acceptance);

  for (const e of g.edges) {
    if (placed.has(e.s) && placed.has(e.t)) {
      els.push({ data: { id: e.id, source: e.s, target: e.t }, classes: `rel ${e.l}${e.intra ? " intra" : ""}` });
    }
  }
  for (const m of g.means) {
    // the weight of a reviewer in their mean is the same for all of them: not written on every line
    if (placed.has(m.s) && placed.has(m.t)) els.push({ data: { id: `mean:${m.s}>${m.t}`, source: m.s, target: m.t, w: m.t === REVIEWERS_MEAN ? "" : `× ${+m.w.toFixed(2)}` }, classes: "agg" });
  }
  return els;
}

/** The CSS tokens used by the graph, read once per style (getComputedStyle is costly inside style mappers). */
function readTokens(): (k: string) => string {
  const css = getComputedStyle(document.documentElement);
  const cache = new Map<string, string>();
  return k => {
    let v = cache.get(k);
    if (v === undefined) { v = css.getPropertyValue(k).trim(); cache.set(k, v); }
    return v;
  };
}

export interface StyleRule {
  selector: string;
  style: Record<string, unknown>;
}

/**
 * Style of the graph; colours come from the CSS tokens, so it is applied again when the theme changes.
 * colorBy "polarity": the reviewer arguments take the colour of strength or weakness, every other component is neutral.
 */
export function graphStyle(
  p: Paper, scoreCol: string, scoreCols: string[], colorBy: ColorBy = "role", meta: MetaScore = "fixed",
  aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
): StyleRule[] {
  const v = readTokens();
  const sans = "Noto Sans Variable, Noto Sans, Helvetica Neue, Arial, sans-serif";
  // criteria, stances and Acceptance: the value computed on the second line (data "val")
  const topLabel = (ele: NodeSingular) => { const x = ele.data("val"); return typeof x === "number" ? `${ele.data("label")}\n${x.toFixed(2)}` : ele.data("label"); };
  // arguments: name, then strength (the final one after a gradual semantics)
  const argLabel = (ele: NodeSingular) => {
    const sw = ele.data("sw");
    const s = typeof sw === "number" ? sw : scoreCol ? scoreOf(p, ele.id(), scoreCol, scoreCols, meta, aspW) : null;
    return s == null ? ele.data("label") : `${ele.data("label")}\n${shortScore(s)}`;
  };
  const sem = (k: "bg" | "ink") => (ele: NodeSingular) => semColor(ele.data("sv"))[k];
  return [
    { selector: "node.blk", style: {
      shape: "round-rectangle", "corner-radius": 4, "background-color": v("--block"), "background-opacity": 1,
      "border-width": 1, "border-color": v("--line"), label: "data(label)", "text-valign": "top", "text-halign": "center",
      "font-size": 12, "font-weight": 600, color: v("--muted"), "text-margin-y": -7, padding: 14, "min-zoomed-font-size": 5,
      "font-family": sans } },
    { selector: "node.pane", style: { "background-color": v("--canvas"), "border-width": 3, "border-color": v("--line-strong"), "font-size": 46, color: v("--ink"),
      "text-margin-y": -16, padding: 44, "corner-radius": 10, "min-zoomed-font-size": 0 } },
    // alone, its title goes below: the line to Acceptance passes above it
    { selector: "node.pane.solo", style: { "text-valign": "bottom", "text-margin-y": 16 } },
    { selector: "node.ac", style: {
      shape: "round-rectangle", "corner-radius": 5, width: 76, height: 42, label: argLabel, "text-wrap": "wrap", "line-height": 1.15, "font-size": 14, "font-weight": 600,
      "font-family": sans, "text-valign": "center", "text-halign": "center",
      color: v("--ink"), "border-width": 0, "min-zoomed-font-size": 4,
      "transition-property": "opacity", "transition-duration": 150 } },
    { selector: "node.rev", style: { "background-color": v("--node-rev") } },
    { selector: "node.auth", style: { "background-color": v("--node-auth") } },
    { selector: "node.meta", style: { "background-color": v("--node-meta") } },
    { selector: "node.top", style: { shape: "round-rectangle", "background-color": v("--node-asp"), color: v("--node-asp-ink"), label: topLabel, "text-wrap": "wrap", "font-family": sans,
      "font-weight": 600, "font-size": 22, "line-height": 1.15, width: 176, height: 64, "corner-radius": 5, "min-zoomed-font-size": 0 } },
    { selector: "node.stance", style: { "background-color": v("--panel"), color: v("--ink"), "border-width": 3, "border-color": v("--node-asp"), width: 250, height: 74, "font-size": 27 } },
    { selector: "node.mean", style: { width: 370 } },
    { selector: "node.dec", style: { width: 330, height: 112, "font-size": 42 } },
    // strengths / weaknesses of the reviewer arguments; authors and meta-review neutral
    ...(colorBy === "polarity" ? [
      { selector: "node.auth, node.meta", style: { "background-color": v("--block"), "border-width": 1, "border-color": v("--line-strong") } },
      ...(["str", "weak"] as const).map(k => ({ selector: `node.pol-${k}`, style: {
        "background-color": v(`--pol-${k}-soft`), "border-width": 2, "border-color": v(`--pol-${k}`) } })),
    ] : []),
    // leakages of the meta-review: the decision they leak on the border, always (whatever the colouring)
    { selector: "node.leak", style: { shape: "tag", "border-width": 2.5 } },
    { selector: "node.leak-accept", style: { "border-color": v("--accept") } },
    { selector: "node.leak-reject", style: { "border-color": v("--reject") } },
    // value of the semantics computed (data "sv" in [0, 1]): red 0, green 1; the border still tells whose argument it is
    ...([["rev", "--ac-a-edge"], ["auth", "--ac-b-edge"], ["meta", "--mean"], ["top", "--line-strong"]] as const).map(([k, edge]) => ({
      selector: `node.sem.${k}`, style: { "background-color": sem("bg"), color: sem("ink"), "border-width": k === "top" ? 2 : 3, "border-color": v(edge) } })),
    { selector: "node.iso", style: { opacity: 0.45 } },
    { selector: "node.match", style: { "border-width": 2, "border-style": "dashed", "border-color": v("--accent") } },
    { selector: "node.ext", style: { opacity: 0.55 } },
    { selector: "edge", style: { "curve-style": "bezier", width: 1.3, "target-arrow-shape": "triangle", "arrow-scale": 0.75, opacity: 0.55 } },
    { selector: "edge.s", style: { "line-color": v("--sup"), "target-arrow-color": v("--sup") } },
    { selector: "edge.a", style: { "line-color": v("--att"), "target-arrow-color": v("--att"), width: 1.8, opacity: 0.8 } },
    { selector: "edge.intra", style: { "line-style": "dashed", opacity: 0.3 } },
    // means: stance of a thread, mean of the reviewers, Acceptance
    { selector: "edge.agg", style: { "line-color": v("--line-strong"), "target-arrow-color": v("--line-strong"), width: 4, opacity: 1, "arrow-scale": 1.3, events: "no",
      label: "data(w)", "font-size": 24, "font-family": sans, color: v("--muted"), "text-background-color": v("--canvas"), "text-background-opacity": 1, "text-background-padding": 3 } },
    { selector: ".off", style: { display: "none" } },
    { selector: ".faded", style: { opacity: 0.07 } },
    { selector: "edge.focus", style: { opacity: 1, width: 2.6, "z-index": 10 } },
    { selector: "node.focus", style: { opacity: 1 } },
    { selector: "edge.hov", style: { opacity: 1, width: 3.4, "z-index": 20 } },
    { selector: "node.hov", style: { "border-width": 2, "border-color": v("--ink"), opacity: 1 } },
    { selector: "node.sel", style: { "border-width": 3, "border-style": "solid", "border-color": v("--accent"), opacity: 1 } },
    { selector: "edge.sel", style: { opacity: 1, width: 4, "z-index": 30 } },
    // class of nodes highlighted from the legend
    { selector: ".kdim", style: { opacity: 0.08 } },
    { selector: "node.kon", style: { opacity: 1, "border-width": 3, "border-color": v("--ink") } },
    { selector: "edge.kon", style: { opacity: 0.9 } },
    // chain of the "paths" mode, on top of every other state
    { selector: ".cdim", style: { opacity: 0.07 } },
    { selector: "node.cfocus", style: { opacity: 1 } },
    { selector: "edge.chain", style: { opacity: 1, width: 4.5, "arrow-scale": 1.1, "line-style": "solid", "z-index": 40 } },
  ];
}

/** Whether an edge passes the support / attack filters. */
export const edgeOn = (e: GraphEdge | undefined, f: GraphFilters): boolean => !!e && (e.l === "s" ? f.sup : f.att);

/** Nodes kept by the focus modes: neighbours only, or the whole chain of what the node reaches and what reaches it. */
export function focusSet(g: GraphIndex, id: string, f: GraphFilters): Set<string> {
  const keep = new Set([id]);
  if (f.focus === "near") {
    for (const e of [...(g.out[id] ?? []), ...(g.inc[id] ?? [])]) if (edgeOn(e, f)) { keep.add(e.s); keep.add(e.t); }
    return keep;
  }
  const dirs: [Record<string, GraphEdge[]>, (e: GraphEdge) => string][] = [[g.out, e => e.t], [g.inc, e => e.s]];
  for (const [dir, next] of dirs) {
    const stack = [id], seen = new Set([id]);
    while (stack.length) {
      for (const e of dir[stack.pop()!] ?? []) {
        const n = next(e);
        if (edgeOn(e, f) && !seen.has(n)) { seen.add(n); keep.add(n); stack.push(n); }
      }
    }
  }
  return keep;
}

/** Applies the filters (edge types, thread, isolated nodes) and the focus on the selected node or edge. */
export function applyFilters(cy: Core, g: GraphIndex, f: GraphFilters, sel: string | null, edgeSel: string | null): void {
  cy.batch(() => {
    cy.elements().removeClass("off faded focus sel ext");
    cy.edges(".rel").forEach(x => { x.toggleClass("off", !edgeOn(g.byId[x.id()], f)); });
    let keep: Set<string> | null = null, own: Set<string> | null = null;
    if (f.thread !== "all") {
      own = new Set(Object.keys(g.node).filter(id => String(g.node[id].thread) === f.thread));
      keep = new Set(own);
      for (const id of own) {
        for (const e of [...(g.out[id] ?? []), ...(g.inc[id] ?? [])]) if (edgeOn(e, f)) { keep.add(e.s); keep.add(e.t); }
      }
    }
    if (sel && f.focus !== "fade") keep = focusSet(g, sel, f);
    if (edgeSel) keep = null;
    if (keep) {
      const k = keep, o = own;
      if (sel) k.add(sel);
      cy.nodes(".ac").forEach(n => {
        n.toggleClass("off", !k.has(n.id()));
        n.toggleClass("ext", !!o && !o.has(n.id()) && n.id() !== sel);
      });
    }
    if (!f.iso) cy.nodes(".iso").forEach(n => { if (n.id() !== sel) n.addClass("off"); });
    cy.nodes(".blk").forEach(b => { b.toggleClass("off", b.descendants(".ac").filter(c => !c.hasClass("off")).empty()); });
    if (edgeSel) {
      const e = cy.getElementById(edgeSel);
      cy.elements().not(".blk").not(e).not(e.connectedNodes()).addClass("faded");
      e.addClass("sel");
      e.connectedNodes().addClass("focus");
    } else if (sel) {
      const n = cy.getElementById(sel);
      const edges = n.connectedEdges().not(".off");
      if (f.focus === "fade") cy.elements().not(".blk").not(n).not(edges).not(edges.connectedNodes()).addClass("faded");
      edges.addClass("focus");
      edges.connectedNodes().addClass("focus");
      n.addClass("sel");
    }
  });
}

/**
 * Highlights one chain of the "paths" mode: everything else is dimmed and the chain is drawn thicker. Kept apart from
 * applyFilters so that hovering the chains in the panel touches only the classes of the chain.
 */
export function highlightChain(cy: Core, chain: Chain | null): void {
  cy.batch(() => {
    cy.$(".cdim, .cfocus, .chain").removeClass("cdim cfocus chain");
    if (!chain) return;
    const nodes = new Set(chain.nodes), edges = new Set(chain.edges.map(e => e.id));
    cy.elements().not(".blk").forEach(x => {
      const id = x.id(), node = x.isNode();
      if (node ? nodes.has(id) : edges.has(id)) x.addClass(node ? "cfocus" : "chain");
      else x.addClass("cdim");
    });
  });
}

/** Selector of the nodes of a legend class (see NodeClass). */
export const classSelector = (k: NodeClass): string => `node.ac.${k}`;

/**
 * Highlights a class of nodes chosen in the legend: the other components and the edges that touch none of the class
 * are dimmed. Kept apart from applyFilters, like highlightChain.
 */
export function highlightClass(cy: Core, k: NodeClass | null): void {
  cy.batch(() => {
    cy.$(".kdim, .kon").removeClass("kdim kon");
    if (!k) return;
    const on = cy.$(classSelector(k));
    const edges = on.connectedEdges();
    on.addClass("kon");
    edges.addClass("kon");
    cy.nodes(".ac").not(on).not(edges.connectedNodes()).addClass("kdim");
    cy.edges().not(edges).addClass("kdim");
  });
}
