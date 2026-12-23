// The discussion replayed turn by turn. All the threads go on side by side (overallOf): first every review, then the
// authors' replies to every reviewer, and so on, and the meta-review at the end; one thread can also be replayed alone.
// Consecutive messages of the same side are one turn. After every turn the graph of each thread (its arguments so far,
// their relations and the reviewer's three criteria) is solved again, so that the criteria and the stance of the reviewer
// move as the discussion goes on. The last step gives the same values as the graph view. The meta-review is replayed the
// same way: a graph of its own with a single turn.
import { solve } from "./evaluation";
import { ASPECTS, META, STANCE_WEIGHT, graphIndex, nodeId, ownerOf, parseTagged, stanceId, type Aspect } from "./model";
import { META_THREAD } from "./route";
import type { Message, Paper, RelationLabel, Thread } from "./types";

export interface ReplayNode { id: string; name: string; kind: "rev" | "auth" | "meta"; step: number; text: string }
/** t: an argument, or a criterion ("Soundness", ...). step: the turn with which the relation appears. */
export interface ReplayEdge { s: string; t: string; l: RelationLabel; step: number }
/** ms: the messages of the turn, all of the same side. */
export interface ReplayStep { ms: Message[]; strength: Record<string, number>; criteria: Record<Aspect, number>; stance: number }
/** counted: false for a reviewer whose review has no annotated argument, who has no stance in the graph and is left out of the mean. */
export interface Replay { counted: boolean; thread: Thread; nodes: ReplayNode[]; edges: ReplayEdge[]; steps: ReplayStep[] }

const metaThreads = new WeakMap<Paper, Thread>();
/** The meta-review as a thread with one message (null when the paper has none). */
export function metaThread(p: Paper): Thread | null {
  const mr = p.metareview;
  if (!mr) return null;
  let t = metaThreads.get(p);
  if (!t) {
    const m: Message = { tid: mr.tid, turn: 0, id_turno: 0, speaker: "reviewer", area_chair: true, text: mr.text.replace(/^Metareview:\s*/i, ""), signature: mr.signature, date: mr.date };
    metaThreads.set(p, t = { i: META_THREAD, name: "Meta-review", review: false, graph: true, rating: [null, null], messages: [m] });
  }
  return t;
}

/** Consecutive messages of the same side together. */
function turnsOf(t: Thread): Message[][] {
  const turns: Message[][] = [];
  for (const m of t.messages) {
    const last = turns[turns.length - 1];
    if (last && last[0].speaker === m.speaker) last.push(m); else turns.push([m]);
  }
  return turns;
}

const cache = new WeakMap<Thread, Replay>();

export function replayOf(p: Paper, thread: Thread): Replay {
  const hit = cache.get(thread);
  if (hit) return hit;
  const meta = thread.i === META_THREAD;
  const g = graphIndex(p), nodes: ReplayNode[] = [];
  const turns = turnsOf(thread);
  turns.forEach((ms, step) => ms.forEach(m => {
    for (const seg of parseTagged(m.text)) {
      if (seg.t === "ac") nodes.push({ id: nodeId(m.tid, seg.ac), name: g.node[nodeId(m.tid, seg.ac)]?.label ?? seg.ac, kind: meta ? "meta" : m.speaker === "author" ? "auth" : "rev", step, text: seg.s.trim() });
    }
  }));
  const stepOf = new Map(nodes.map(n => [n.id, n.step]));
  const reviewer = meta ? META : ownerOf(thread);
  const edges: ReplayEdge[] = [], seen = new Set<string>();
  const add = (s: string, t: string, l: RelationLabel, step: number) => {
    if (seen.has(`${s}>${t}`)) return; // one relation per pair: the first
    seen.add(`${s}>${t}`);
    edges.push({ s, t, l, step });
  };
  for (const [s, t, l, k] of p.edges ?? []) {
    if (meta) { if (k === "metareview_aspect" && stepOf.has(s)) add(s, t, l, 0); }
    else if (k === "thread" && stepOf.has(s) && stepOf.has(t)) add(s, t, l, Math.max(stepOf.get(s)!, stepOf.get(t)!));
  }
  if (!meta) for (const [s, t, l] of p.review_criteria ?? []) if (stepOf.has(s) && s.split("|")[0] === reviewer) add(s, t, l, stepOf.get(s)!);

  const steps = turns.map((ms, step): ReplayStep => {
    const base = new Map<string, number>(ASPECTS.map(a => [a as string, 0.5]));
    for (const n of nodes) if (n.step <= step) base.set(n.id, p.scores?.[n.id]?.[0] ?? (meta ? 1 : 0.5));
    const strength = solve(base, edges.filter(e => e.step <= step));
    const criteria = Object.fromEntries(ASPECTS.map(a => [a, strength[a]])) as Record<Aspect, number>;
    return { ms, strength, criteria, stance: ASPECTS.reduce((k, a) => k + STANCE_WEIGHT[a] * criteria[a], 0) };
  });
  const r = { counted: !!g.node[stanceId(reviewer)], thread, nodes, edges, steps };
  cache.set(thread, r);
  return r;
}

/** One turn of the whole discussion, or the decision that closes it for the program chair (no thread goes on with it). cols: the threads that go on with it; at: the last turn so far of every thread (-1: none yet). */
export interface OverallStep { side: ReplayNode["kind"] | "decision"; cols: number[]; at: number[]; reviewers: number | null; meta: number | null; acceptance: number }
export interface Overall { cols: Replay[]; steps: OverallStep[] }

/** Several threads replayed side by side. The Acceptance is that of the graph view, over what there is so far. */
export function overallOf(p: Paper, threads: Thread[]): Overall {
  const cols = threads.map(t => replayOf(p, t));
  const isMeta = (c: Replay) => c.thread.i === META_THREAD;
  const reviewers = cols.filter(c => !isMeta(c));
  const step = (k: number, withMeta: boolean): OverallStep => {
    const at = cols.map(c => (isMeta(c) ? (withMeta ? 0 : -1) : Math.min(k, c.steps.length - 1)));
    const stances = (meta: boolean) => cols.flatMap((c, j) => (c.counted && at[j] >= 0 && isMeta(c) === meta ? [c.steps[at[j]].stance] : []));
    const rev = stances(false), meta = stances(true)[0] ?? null;
    const mean = rev.length ? rev.reduce((a, b) => a + b, 0) / rev.length : null;
    const on = cols.flatMap((c, j) => (isMeta(c) === withMeta && (withMeta || k < c.steps.length) ? [j] : []));
    const side = withMeta ? "meta" : cols[on[0]].steps[k].ms[0].speaker === "author" ? "auth" : "rev";
    return { side, cols: on, at, reviewers: mean, meta, acceptance: mean == null ? meta ?? 0.5 : meta == null ? mean : (mean + meta) / 2 };
  };
  const rounds = Math.max(0, ...reviewers.map(c => c.steps.length));
  const steps = Array.from({ length: rounds }, (_, k) => step(k, false));
  if (reviewers.length < cols.length) steps.push(step(rounds - 1, true));
  return { cols, steps };
}
