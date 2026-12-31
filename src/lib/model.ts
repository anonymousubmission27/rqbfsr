import type {
  GraphEdge, GraphIndex, GraphNode, Leakage, LoadedData, MeanLink, Message, Paper, RawEdge, RelationLabel, Thread, ViewerData,
} from "./types";
import { polarities, type Polarity } from "./polarity";

export const ASPECTS = ["Soundness", "Presentation", "Contribution"] as const;
export type Aspect = (typeof ASPECTS)[number];
export type AspectWeights = Record<Aspect, number>;
export const DEFAULT_ASPECT_WEIGHTS: AspectWeights = { Soundness: 0.5, Presentation: 0.5, Contribution: 0.5 };
export const STANCE_WEIGHT: AspectWeights = { Soundness: 0.4, Presentation: 0.2, Contribution: 0.4 };
export const META = "meta";
export const criterionId = (owner: string, a: string): string => `${owner}:${a}`;
export const stanceId = (owner: string): string => `stance:${owner}`;
export const REVIEWERS_MEAN = "stance:reviewers";
export const ownerOf = (t: Thread): string => t.messages[0].tid.split("|")[0];
const weightOk = (x: unknown) => typeof x === "number" && x >= 0 && x <= 1;
export const isAspectWeights = (v: unknown): boolean =>
  !!v && typeof v === "object" && ASPECTS.every(a => weightOk((v as Record<string, unknown>)[a]));
export const aspectWeightsText = (w: AspectWeights): string => ASPECTS.map(a => `${a[0]} ${w[a]}`).join(" · ");
export const REL: Record<RelationLabel, [string, string]> = {
  s: ["supports", "supported by"],
  a: ["attacks", "attacked by"],
};

export const ASPECT_INFO: Record<string, { name: string; short: string; criterion: string | null }> = {
  soundness_correctness: { name: "Soundness/correctness", short: "Correct.", criterion: "Soundness" },
  substance: { name: "Substance", short: "Subst.", criterion: "Soundness" },
  meaningful_comparison: { name: "Meaningful comparison", short: "Compar.", criterion: "Soundness" },
  replicability: { name: "Replicability", short: "Replic.", criterion: "Soundness" },
  clarity: { name: "Clarity", short: "Clarity", criterion: "Presentation" },
  typos: { name: "Typos", short: "Typos", criterion: "Presentation" },
  originality: { name: "Originality", short: "Orig.", criterion: "Contribution" },
  motivation_impact: { name: "Motivation/impact", short: "Motiv.", criterion: "Contribution" },
  other: { name: "Other", short: "Other", criterion: null },
};
export const ASPECT_KEYS = Object.keys(ASPECT_INFO);

export const aspectOf = (p: Paper, nid: string): string | null => {
  const a = p.aspects?.[nid];
  return a && a in ASPECT_INFO ? a : null;
};
export const aspectName = (a: string): string => ASPECT_INFO[a]?.name ?? a;

export function aspectCounts(p: Paper): [string, number][] {
  const counts = new Map<string, number>();
  for (const a of Object.values(p.aspects ?? {})) counts.set(a, (counts.get(a) ?? 0) + 1);
  return ASPECT_KEYS.filter(k => counts.has(k)).map(k => [k, counts.get(k)!]);
}

export function aspectGroups(p: Paper): { criterion: string | null; total: number; aspects: [string, number][] }[] {
  const counts = aspectCounts(p);
  return [...ASPECTS, null]
    .map(c => {
      const aspects = counts.filter(([a]) => ASPECT_INFO[a].criterion === c);
      return { criterion: c, total: aspects.reduce((k, [, n]) => k + n, 0), aspects };
    })
    .filter(x => x.aspects.length > 0);
}

export type Segment = { t: "text"; s: string } | { t: "ac"; ac: string; s: string };

export function parseTagged(text: string): Segment[] {
  const out: Segment[] = [];
  const re = /<(\/?)(AC\d+)>/g;
  let m: RegExpExecArray | null;
  let pos = 0, open: string | null = null, start = 0;
  while ((m = re.exec(text))) {
    if (!m[1]) {
      if (m.index > pos) out.push({ t: "text", s: text.slice(pos, m.index) });
      open = m[2];
      start = re.lastIndex;
    } else if (open === m[2]) {
      out.push({ t: "ac", ac: open, s: text.slice(start, m.index) });
      open = null;
    }
    pos = re.lastIndex;
  }
  if (pos < text.length) out.push({ t: "text", s: text.slice(pos) });
  return out;
}

export const countAC = (text: string | undefined): number => parseTagged(text ?? "").filter(x => x.t === "ac").length;
export const nodeId = (tid: string, ac: string): string => `${tid}__${ac}`;
export const graphThreads = (p: Paper): Thread[] => p.threads.filter(t => t.graph !== false && t.review !== false);
export const reviewThreads = (p: Paper): Thread[] => p.threads.filter(t => t.review !== false);
export const toAspect = (e: GraphEdge): boolean => e.k !== "thread";
export const leakagesOf = (p: Paper): Leakage[] => (p.metareview?.leakage ?? []).filter(l => l && typeof l.id === "string");
export const leakLabel = (id: string): string => id.slice(id.lastIndexOf("__") + 2);
export function metaTaggedText(p: Paper): string {
  const mr = p.metareview;
  if (!mr) return "";
  const lt = mr.leakage_text, ls = leakagesOf(p);
  if (!lt || !ls.length) return mr.text;
  const owners = ls.flatMap(l => Array<Leakage>(Math.max(1, Array.isArray(l.spans) ? l.spans.length : 1)).fill(l));
  let k = 0;
  return lt.replace(/\[leakage\]([\s\S]*?)\[leakage\]/g, (_, body: string) => {
    const l = owners[k++];
    if (!l) return body;
    const n = leakLabel(l.id).replace(/^L/, "");
    return `<LK${n}>${body}</LK${n}>`;
  });
}

export const roleOf = (m: Message): string =>
  m.area_chair ? "area chair" : m.speaker === "author" ? "authors" : "reviewer";

export const msgWho = (t: Thread, m: Message): string =>
  m.turn === 0 ? `${t.name} · review` : `${t.name} · turn ${m.id_turno} · ${roleOf(m)}`;

const shownMessage = (m: Message, t: Thread, withAuthors: boolean, hidden: readonly number[]): boolean =>
  !hidden.includes(t.i) && (withAuthors || m.speaker !== "author");

const caches = new Map<string, WeakMap<Paper, GraphIndex>>();
const modeKey = (withMeta: boolean, withAuthors: boolean, hidden: readonly number[], hidePol: readonly Polarity[]) =>
  `${withMeta ? "m" : "-"}${withAuthors ? "a" : "-"}${[...hidden].sort((a, b) => a - b).join(",")}|${POL_KEYS.filter(k => hidePol.includes(k)).join(",")}`;
const POL_KEYS: Polarity[] = ["str", "weak"];
function cacheOf<T>(all: Map<string, WeakMap<Paper, T>>, key: string): WeakMap<Paper, T> {
  let c = all.get(key);
  if (!c) all.set(key, c = new WeakMap());
  return c;
}

export function graphIndex(
  p: Paper, withMeta = true, withAuthors = true, hiddenThreads: readonly number[] = [], hidePol: readonly Polarity[] = [],
): GraphIndex {
  const cache = cacheOf(caches, modeKey(withMeta, withAuthors, hiddenThreads, hidePol));
  const hit = cache.get(p);
  if (hit) return hit;
  const node: Record<string, GraphNode> = {};
  const means: MeanLink[] = [];
  const hidden = new Set<string>();
  const add = (text: string, tid: string, info: Omit<GraphNode, "id" | "label" | "text">, label: (ac: string) => string) => {
    for (const seg of parseTagged(text)) {
      if (seg.t !== "ac") continue;
      const id = nodeId(tid, seg.ac);
      node[id] = { ...info, id, ac: seg.ac, tid, label: label(seg.ac), text: seg.s.trim() };
    }
  };
  const top = (owner: string, thread: number | string, who: string) => {
    for (const a of ASPECTS) {
      node[criterionId(owner, a)] = { id: criterionId(owner, a), label: a, kind: "asp", crit: a, thread, turn: 0, text: "", who: `${who} · criterion` };
      means.push({ s: criterionId(owner, a), t: stanceId(owner), w: STANCE_WEIGHT[a] });
    }
    node[stanceId(owner)] = { id: stanceId(owner), label: who, kind: "stance", thread, turn: 0, text: "", who: "Stance" };
  };
  const owners: string[] = [];
  for (const t of p.threads) {
    const drawn = t.graph !== false && t.review !== false;
    for (const m of t.messages) {
      if (!drawn || !shownMessage(m, t, withAuthors, hiddenThreads)) {
        for (const seg of parseTagged(m.text)) if (seg.t === "ac") hidden.add(nodeId(m.tid, seg.ac));
        continue;
      }
      const role = m.area_chair ? "M" : m.speaker === "author" ? "A" : "R";
      add(m.text, m.tid,
        { kind: m.speaker === "author" ? "auth" : "rev", speaker: m.speaker, thread: t.i, turn: m.turn, who: msgWho(t, m) },
        ac => `${m.id_turno}_${role}${ac}`);
    }
    if (drawn && !hiddenThreads.includes(t.i) && t.messages.some(m => m.turn === 0 && m.speaker !== "author" && countAC(m.text))) {
      owners.push(ownerOf(t));
      top(ownerOf(t), t.i, t.name.replace(/_/g, " "));
    }
  }
  if (hidePol.length) {
    const pol = polarities(p);
    for (const id of Object.keys(node)) {
      if (node[id].kind === "rev" && pol[id] && hidePol.includes(pol[id])) { delete node[id]; hidden.add(id); }
    }
  }
  const mr = withMeta ? p.metareview : null;
  if (mr) {
    add(mr.text, mr.tid, { kind: "meta", thread: "META", turn: 0, who: "Meta-review" }, ac => ac.replace("AC", "M"));
    for (const l of leakagesOf(p)) {
      const pol = l.polarity === "reject" ? "reject" : "accept";
      node[l.id] = { id: l.id, label: leakLabel(l.id), kind: "meta", thread: "META", turn: 0, ac: leakLabel(l.id), tid: mr.tid,
        text: l.text.trim(), who: `Meta-review · leakage (${pol})`,
        leak: { polarity: pol, weight: typeof l.weight === "number" ? l.weight : 1 } };
    }
    top(META, "META", "Meta-review");
  }
  if (owners.length) {
    node[REVIEWERS_MEAN] = { id: REVIEWERS_MEAN, label: "Mean of the reviewers", kind: "stance", thread: "ALL", turn: 0, text: "", who: "Every reviewer counts the same" };
    for (const o of owners) means.push({ s: stanceId(o), t: REVIEWERS_MEAN, w: 1 / owners.length });
  }
  node.Acceptance = { id: "Acceptance", label: "Acceptance", kind: "dec", thread: "ALL", turn: 0, text: "", who: "Predicted acceptance of the paper" };
  if (owners.length) means.push({ s: REVIEWERS_MEAN, t: "Acceptance", w: mr ? 0.5 : 1 });
  if (mr) means.push({ s: stanceId(META), t: "Acceptance", w: owners.length ? 0.5 : 1 });

  const warnings: string[] = [];
  const base: RawEdge[] = [
    ...(p.edges ?? []).filter(e => e[3] === "thread"),
    ...(p.review_criteria ?? []).map(([s, a, l]): RawEdge => [s, criterionId(s.split("|")[0], a), l, "review_aspect"]),
    ...(mr ? (p.edges ?? []).filter(e => e[3] === "metareview_aspect").map(([s, a, l]): RawEdge => [s, criterionId(META, a), l, "metareview_aspect"]) : []),
  ];
  const pairs = new Set<string>();
  const edges: GraphEdge[] = base
    .filter(([s, t]) => {
      if (hidden.has(s) || hidden.has(t)) return false;
      if (!node[s] || !node[t]) {
        warnings.push(`${s} → ${t}: missing component, relation ignored`);
        return false;
      }
      if (pairs.has(`${s}>${t}`)) {
        warnings.push(`${s} → ${t}: duplicate relation, first one kept`);
        return false;
      }
      pairs.add(`${s}>${t}`);
      return true;
    })
    .map(([s, t, l, k]) => ({
      id: `${s}>${t}`, s, t, l, k,
      intra: k === "thread" && node[s].thread === node[t].thread && node[s].turn === node[t].turn,
    }));
  const out: Record<string, GraphEdge[]> = {}, inc: Record<string, GraphEdge[]> = {}, byId: Record<string, GraphEdge> = {};
  for (const e of edges) {
    (out[e.s] ??= []).push(e);
    (inc[e.t] ??= []).push(e);
    byId[e.id] = e;
  }
  const g: GraphIndex = { node, out, inc, edges, byId, means, warnings };
  cache.set(p, g);
  return g;
}

export type MetaScore = "fixed" | "argument" | "classification";
export const META_SCORES: [MetaScore, string][] = [["fixed", "1 (all)"], ["argument", "argument"], ["classification", "classification"]];
export const isMetaScore = (v: unknown): boolean => META_SCORES.some(([k]) => k === v);

export function scoreColOf(p: Paper, nid: string, col: string, meta: MetaScore = "fixed"): string | null {
  if (!col) return null;
  const n = graphIndex(p).node[nid];
  if (n && (n.kind === "asp" || n.kind === "stance" || n.kind === "dec")) return null;
  if (n?.leak) return null;
  if (n?.kind === "meta") return meta === "fixed" ? null : meta;
  return col;
}

export function scoreOf(
  p: Paper, nid: string, col: string, scoreCols: string[], meta: MetaScore = "fixed",
  aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
): number | null {
  if (!col) return null;
  const n = graphIndex(p).node[nid];
  if (n?.kind === "asp") return aspW[n.crit as Aspect] ?? 0.5;
  if (n?.kind === "stance" || n?.kind === "dec") return null;
  if (n?.leak) return n.leak.weight;
  const c = scoreColOf(p, nid, col, meta);
  if (n?.kind === "meta" && (c == null || !scoreCols.includes(c) || p.scores?.[nid]?.[scoreCols.indexOf(c)] == null)) return 1;
  const v = c == null ? null : p.scores?.[nid]?.[scoreCols.indexOf(c)];
  return v ?? (n ? 0.5 : null);
}

export const scoreName = (col: string): string => col;
export const scoreCode = scoreName;
export const rawScoreOf = (p: Paper, nid: string, col: string, scoreCols: string[]): number | null =>
  p.scores?.[nid]?.[scoreCols.indexOf(col)] ?? null;
export const fmtScore = (v: number | null): string => (v == null ? "–" : String(+v.toFixed(4)));
export const shortScore = (v: number): string => String(+v.toFixed(2));
export const fmt = (v: number | null | undefined): string => (v == null ? "–" : String(v));

export interface GraphStats { args: number; support: number; attack: number; inThreads: number; reviewCriteria: number; metaCriteria: number; isolated: number }

export function graphStats(g: GraphIndex): GraphStats {
  const args = Object.values(g.node).filter(n => n.kind === "rev" || n.kind === "auth" || n.kind === "meta");
  const n = (f: (e: GraphEdge) => boolean) => g.edges.filter(f).length;
  return {
    args: args.length, support: n(e => e.l === "s"), attack: n(e => e.l === "a"), inThreads: n(e => e.k === "thread"),
    reviewCriteria: n(e => e.k === "review_aspect"), metaCriteria: n(e => e.k === "metareview_aspect"),
    isolated: args.filter(x => !g.out[x.id] && !g.inc[x.id]).length,
  };
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

export function validateData(json: unknown, source: string): LoadedData {
  if (!isObject(json) && !Array.isArray(json)) throw new Error("The file is not a JSON object.");
  const list = Array.isArray(json) ? json : (json as Partial<ViewerData>).papers;
  if (!Array.isArray(list)) {
    throw new Error("The list \"papers\" is missing.");
  }
  const declared = Array.isArray(json) ? undefined : (json as Partial<ViewerData>).score_cols;
  const cols = Array.isArray(declared) ? declared.filter((c): c is string => typeof c === "string") : [];
  const papers: Paper[] = [], errors: string[] = [];
  const seen = new Set<string>();
  list.forEach((raw: unknown, k: number) => {
    const p = raw as Partial<Paper> | null;
    const name = (isObject(p) && typeof p.paper_id === "string" && p.paper_id) || `#${k + 1}`;
    const problem =
      !isObject(p) ? "not an object"
      : typeof p.paper_id !== "string" || !p.paper_id ? "paper_id is missing"
      : seen.has(p.paper_id) ? "duplicate paper_id"
      : !Array.isArray(p.threads) || !p.threads.length ? "no thread"
      : p.threads.some(t => !isObject(t) || !Array.isArray(t.messages)) ? "thread without messages"
      : !p.threads.some(t => t.messages.length > 0) ? "thread without messages"
      : !Array.isArray(p.edges) ? "no annotated relation"
      : null;
    if (problem) {
      errors.push(`${name}: ${problem}`);
      return;
    }
    const paper = p as Paper;
    seen.add(paper.paper_id);
    papers.push({
      ...paper, threads: paper.threads.filter(t => t.messages.length > 0), metareview: paper.metareview ?? null,
      decision: paper.decision === "Accept" ? "Accept" : "Reject",
    });
  });
  for (const p of papers) for (const w of graphIndex(p).warnings) errors.push(`${p.paper_id}: ${w}`);
  return { papers, scoreCols: cols, errors, source };
}
