// Data model of the viewer: the two graphs of the evaluation, never linked to each other.
//   - Graph of the reviewers: one thread per reviewer, with the arguments of that reviewer and of the authors' replies,
//     their relations, and the reviewer's own Soundness, Presentation and Contribution. The authors' general comments
//     (threads with review: false) are not in it.
//   - Graph of the meta-review: its arguments and its own three criteria.
// Above them there are only means: stance of a thread = .4 soundness + .2 presentation + .4 contribution; Acceptance =
// half the mean stance of the reviewers + half the stance of the meta-review (the mean of the reviewers without it).
// Node ids: "<tid>__ACk" for the arguments, "<reviewer>:Soundness" / "meta:Soundness" for the criteria.

import type {
  GraphEdge, GraphIndex, GraphNode, Leakage, LoadedData, MeanLink, Message, Paper, RawEdge, RelationLabel, Thread, ViewerData,
} from "./types";
import { polarities, type Polarity } from "./polarity";

export const ASPECTS = ["Soundness", "Presentation", "Contribution"] as const;
export type Aspect = (typeof ASPECTS)[number];
/** Initial strength in [0, 1] of the criteria of every thread: 0.5 as in the evaluation, unless changed. */
export type AspectWeights = Record<Aspect, number>;
export const DEFAULT_ASPECT_WEIGHTS: AspectWeights = { Soundness: 0.5, Presentation: 0.5, Contribution: 0.5 };
/** Weight of each criterion in the stance of a thread. */
export const STANCE_WEIGHT: AspectWeights = { Soundness: 0.4, Presentation: 0.2, Contribution: 0.4 };
export const META = "meta";
export const criterionId = (owner: string, a: string): string => `${owner}:${a}`;
export const stanceId = (owner: string): string => `stance:${owner}`;
export const REVIEWERS_MEAN = "stance:reviewers";
/** The reviewer of a thread, as in the ids of the nodes. */
export const ownerOf = (t: Thread): string => t.messages[0].tid.split("|")[0];
const weightOk = (x: unknown) => typeof x === "number" && x >= 0 && x <= 1;
export const isAspectWeights = (v: unknown): boolean =>
  !!v && typeof v === "object" && ASPECTS.every(a => weightOk((v as Record<string, unknown>)[a]));
/** Short form of the weights of the criteria, e.g. "S 1 · P 0.5 · C 1". */
export const aspectWeightsText = (w: AspectWeights): string => ASPECTS.map(a => `${a[0]} ${w[a]}`).join(" · ");
export const REL: Record<RelationLabel, [string, string]> = {
  s: ["supports", "supported by"],
  a: ["attacks", "attacked by"],
};

/** The aspects of the reviewer arguments (ASAP-Review, plus "other") and the review criterion each belongs to. */
/** short: abbreviation written inside the graph nodes when they are coloured by aspect. */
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

/** Aspect of a node (reviewer arguments only), or null. */
export const aspectOf = (p: Paper, nid: string): string | null => {
  const a = p.aspects?.[nid];
  return a && a in ASPECT_INFO ? a : null;
};
export const aspectName = (a: string): string => ASPECT_INFO[a]?.name ?? a;

/** Number of reviewer arguments per aspect. */
export function aspectCounts(p: Paper): [string, number][] {
  const counts = new Map<string, number>();
  for (const a of Object.values(p.aspects ?? {})) counts.set(a, (counts.get(a) ?? 0) + 1);
  return ASPECT_KEYS.filter(k => counts.has(k)).map(k => [k, counts.get(k)!]);
}

/** The aspects present in a paper grouped by review criterion (null = no criterion), in the order of ASPECTS. */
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

/** Text with <ACi> tags -> text and component segments in reading order. */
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
/** Threads drawn in the graph (one column each): the reviews, without the authors' general comments. */
export const graphThreads = (p: Paper): Thread[] => p.threads.filter(t => t.graph !== false && t.review !== false);
/** Threads of the reviews (with a rating). */
export const reviewThreads = (p: Paper): Thread[] => p.threads.filter(t => t.review !== false);
/** Edges towards the criteria, counted apart from those between arguments. */
export const toAspect = (e: GraphEdge): boolean => e.k !== "thread";
/** Leakages of the meta-review (passages that leak the area chair's decision). */
export const leakagesOf = (p: Paper): Leakage[] => (p.metareview?.leakage ?? []).filter(l => l && typeof l.id === "string");
/** Label of a leakage node ("meta|00__L1" -> "L1"). */
export const leakLabel = (id: string): string => id.slice(id.lastIndexOf("__") + 2);
/**
 * Text of the meta-review for the text view: the leakage spans "[leakage]...[leakage]" become tags <LK1>...</LK1>
 * (the number of their leakage node: each leakage takes as many markers, in order, as it has spans), the text as it
 * is without leakages.
 */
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

/** Who wrote a message, as shown on blocks and nodes. */
export const msgWho = (t: Thread, m: Message): string =>
  m.turn === 0 ? `${t.name} · review` : `${t.name} · turn ${m.id_turno} · ${roleOf(m)}`;

/** Whether a message is in the graph: its thread not hidden, and the authors' rebuttals only when they are shown. */
const shownMessage = (m: Message, t: Thread, withAuthors: boolean, hidden: readonly number[]): boolean =>
  !hidden.includes(t.i) && (withAuthors || m.speaker !== "author");

/** One cache per mode (with / without meta-review, with / without authors), keyed by the paper object. */
const caches = new Map<string, WeakMap<Paper, GraphIndex>>();
const modeKey = (withMeta: boolean, withAuthors: boolean, hidden: readonly number[], hidePol: readonly Polarity[]) =>
  `${withMeta ? "m" : "-"}${withAuthors ? "a" : "-"}${[...hidden].sort((a, b) => a - b).join(",")}|${POL_KEYS.filter(k => hidePol.includes(k)).join(",")}`;
const POL_KEYS: Polarity[] = ["str", "weak"];
function cacheOf<T>(all: Map<string, WeakMap<Paper, T>>, key: string): WeakMap<Paper, T> {
  let c = all.get(key);
  if (!c) all.set(key, c = new WeakMap());
  return c;
}

/**
 * The graphs of a paper: nodes (with text), outgoing and incoming edges, and the means above the threads. Cached per
 * paper object and options.
 * withMeta = false: without the graph of the meta-review (Acceptance is then the mean of the reviewers).
 * withAuthors = false: without the arguments of the authors and their relations.
 * hiddenThreads: reviewers (thread numbers) left out whole.
 * hidePol: polarities ("str" / "weak") whose reviewer arguments are left out, with all their relations.
 */
export function graphIndex(
  p: Paper, withMeta = true, withAuthors = true, hiddenThreads: readonly number[] = [], hidePol: readonly Polarity[] = [],
): GraphIndex {
  const cache = cacheOf(caches, modeKey(withMeta, withAuthors, hiddenThreads, hidePol));
  const hit = cache.get(p);
  if (hit) return hit;
  const node: Record<string, GraphNode> = {};
  const means: MeanLink[] = [];
  // arguments left out on purpose: their relations are dropped without a warning
  const hidden = new Set<string>();
  const add = (text: string, tid: string, info: Omit<GraphNode, "id" | "label" | "text">, label: (ac: string) => string) => {
    for (const seg of parseTagged(text)) {
      if (seg.t !== "ac") continue;
      const id = nodeId(tid, seg.ac);
      node[id] = { ...info, id, ac: seg.ac, tid, label: label(seg.ac), text: seg.s.trim() };
    }
  };
  /** The criteria of a thread and its stance. */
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
    // a reviewer counts when the review has at least one argument, as in the evaluation
    if (drawn && !hiddenThreads.includes(t.i) && t.messages.some(m => m.turn === 0 && m.speaker !== "author" && countAC(m.text))) {
      owners.push(ownerOf(t));
      top(ownerOf(t), t.i, t.name.replace(/_/g, " "));
    }
  }
  // reviewer arguments of a hidden polarity (strengths or weaknesses): out with their relations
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
  // one relation per ordered pair: the id s>t names the edge in cytoscape, which refuses two elements with the same id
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

/**
 * Score given to the meta-review arguments, whatever the score of the reviewers: 1 for all of them, or their own
 * argument / classification score.
 */
export type MetaScore = "fixed" | "argument" | "classification";
export const META_SCORES: [MetaScore, string][] = [["fixed", "1 (all)"], ["argument", "argument"], ["classification", "classification"]];
export const isMetaScore = (v: unknown): boolean => META_SCORES.some(([k]) => k === v);

/** Column whose value a node takes (null: a fixed weight: criteria, Acceptance, meta-review "fixed"). */
export function scoreColOf(p: Paper, nid: string, col: string, meta: MetaScore = "fixed"): string | null {
  if (!col) return null;
  const n = graphIndex(p).node[nid];
  if (n && (n.kind === "asp" || n.kind === "stance" || n.kind === "dec")) return null;
  if (n?.leak) return null;
  if (n?.kind === "meta") return meta === "fixed" ? null : meta;
  return col;
}

/**
 * Initial strength of a node in a score column. The criteria start as set in aspW (0.5 by default); the meta-review
 * takes the score chosen for it (meta), and weighs 1 when it is "fixed" or when the file has no such score for it.
 */
export function scoreOf(
  p: Paper, nid: string, col: string, scoreCols: string[], meta: MetaScore = "fixed",
  aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
): number | null {
  if (!col) return null;
  const n = graphIndex(p).node[nid];
  if (n?.kind === "asp") return aspW[n.crit as Aspect] ?? 0.5;
  if (n?.kind === "stance" || n?.kind === "dec") return null; // a mean, without a strength of its own
  // a leakage: its own weight (1 explicit, 0.5 hedged), whatever the score of the meta-review arguments
  if (n?.leak) return n.leak.weight;
  const c = scoreColOf(p, nid, col, meta);
  if (n?.kind === "meta" && (c == null || !scoreCols.includes(c) || p.scores?.[nid]?.[scoreCols.indexOf(c)] == null)) return 1;
  const v = c == null ? null : p.scores?.[nid]?.[scoreCols.indexOf(c)];
  // an argument without a score starts at 0.5, as in the evaluation
  return v ?? (n ? 0.5 : null);
}

/** Name of a score column as shown in the interface: the column name itself (paper, argument, classification). */
export const scoreName = (col: string): string => col;
export const scoreCode = scoreName;
/** Value of a node in a score column as it is in the file (the meta-review included), or null. */
export const rawScoreOf = (p: Paper, nid: string, col: string, scoreCols: string[]): number | null =>
  p.scores?.[nid]?.[scoreCols.indexOf(col)] ?? null;
export const fmtScore = (v: number | null): string => (v == null ? "–" : String(+v.toFixed(4)));
export const shortScore = (v: number): string => String(+v.toFixed(2));
export const fmt = (v: number | null | undefined): string => (v == null ? "–" : String(v));

export interface GraphStats { args: number; support: number; attack: number; inThreads: number; reviewCriteria: number; metaCriteria: number; isolated: number }

/** Counts of the graphs shown, for the side panel. */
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

/**
 * Checks the loaded JSON: returns the valid papers, the score columns and a message for every paper left out
 * or every relation that points to a missing component. A paper is valid when it has an id, threads with
 * messages and at least one annotated relation.
 */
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
    // threads without messages are left out: every thread has its review as first message (reply tree, export names)
    papers.push({
      ...paper, threads: paper.threads.filter(t => t.messages.length > 0), metareview: paper.metareview ?? null,
      decision: paper.decision === "Accept" ? "Accept" : "Reject",
    });
  });
  for (const p of papers) for (const w of graphIndex(p).warnings) errors.push(`${p.paper_id}: ${w}`);
  return { papers, scoreCols: cols, errors, source };
}
