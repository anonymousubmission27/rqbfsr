import { discussionOf, type Point } from "./discussion";
import { solve, withMeans } from "./evaluation";
import { ASPECTS, META, STANCE_WEIGHT, criterionId, graphIndex, ownerOf, reviewThreads, scoreOf, stanceId, type Aspect } from "./model";
import type { GraphEdge, GraphNode, Paper, Thread } from "./types";

export interface PushRow { thread: Thread | null; push: Record<Aspect, number>; total: number }
export interface Decisive { node: GraphNode; thread: Thread | null; without: number }
export interface Packed { thread: Thread | null; aspect: Aspect; n: number }
export interface Reply { point: Point; without: number }
export interface Why {
  acceptance: number;
  accept: boolean;
  rows: PushRow[];
  reviews: Decisive[];
  meta: Decisive[];
  packed: Packed[];
  noRebuttal: number | null;
  helped: Reply[];
  hurt: Reply[];
  still: number;
}

const MIN = 0.005;
const cache = new WeakMap<Paper, Why | null>();

export function whyOf(p: Paper): Why | null {
  const hit = cache.get(p);
  if (hit !== undefined) return hit;
  const w = build(p);
  cache.set(p, w);
  return w;
}

function build(p: Paper): Why | null {
  const g = graphIndex(p), base = new Map<string, number>();
  for (const n of Object.values(g.node)) if (n.kind !== "stance" && n.kind !== "dec") base.set(n.id, scoreOf(p, n.id, "argument", ["argument"], "argument") ?? 0.5);
  const run = (node: (id: string) => boolean, edge: (e: GraphEdge) => boolean = () => true) =>
    withMeans(g, solve(new Map([...base].filter(([id]) => node(id))), g.edges.filter(e => node(e.s) && node(e.t) && edge(e))));
  const v = run(() => true), acceptance = v.Acceptance;
  if (acceptance == null) return null;
  const accept = acceptance >= 0.5;

  const threads = reviewThreads(p).filter(t => v[stanceId(ownerOf(t))] != null), hasMeta = v[stanceId(META)] != null;
  const half = hasMeta && threads.length ? 0.5 : 1;
  const row = (owner: string, thread: Thread | null, w: number): PushRow => {
    const push = Object.fromEntries(ASPECTS.map(a => [a, w * STANCE_WEIGHT[a] * (v[criterionId(owner, a)] - 0.5)])) as Record<Aspect, number>;
    return { thread, push, total: ASPECTS.reduce((k, a) => k + push[a], 0) };
  };
  const rows = [...threads.map(t => row(ownerOf(t), t, half / threads.length)), ...(hasMeta ? [row(META, null, half)] : [])];

  const byThread = new Map(threads.map(t => [t.i, t]));
  const decisive = (kind: "rev" | "meta") => Object.values(g.node)
    .filter(n => n.kind === kind && !n.leak && (g.out[n.id] ?? []).length > 0)
    .map((node): Decisive => ({ node, thread: byThread.get(node.thread as number) ?? null, without: run(id => id !== node.id).Acceptance }))
    .filter(x => (accept ? acceptance - x.without : x.without - acceptance) >= MIN)
    .sort((a, b) => (accept ? a.without - b.without : b.without - a.without));

  const reviews = decisive("rev"), meta = decisive("meta"), shown = new Set([...reviews, ...meta].map(x => x.node.id));
  const packed = [...threads, ...(hasMeta ? [null] : [])].flatMap(t => ASPECTS.flatMap((aspect): Packed[] => {
    const id = criterionId(t ? ownerOf(t) : META, aspect);
    if (accept ? v[id] < 0.999 : v[id] > 0.001) return [];
    const ids = new Set((g.inc[id] ?? []).filter(e => e.l === (accept ? "s" : "a")).map(e => e.s));
    return ids.size > 1 && ![...ids].some(x => shown.has(x)) ? [{ thread: t, aspect, n: ids.size }] : [];
  })).sort((a, b) => (a.thread ? 1 : 0) - (b.thread ? 1 : 0) || b.n - a.n);

  const replied = discussionOf(p).points.filter(x => !x.strength && x.replies.length > 0);
  const replies = replied.map((point): Reply => ({ point, without: run(() => true, e => !(e.t === point.node.id && g.node[e.s].kind === "auth")).Acceptance }));
  const helped = replies.filter(x => acceptance - x.without >= MIN).sort((a, b) => a.without - b.without);
  const hurt = replies.filter(x => x.without - acceptance >= MIN).sort((a, b) => b.without - a.without);
  return {
    acceptance, accept, rows, reviews, meta, packed,
    noRebuttal: Object.values(g.node).some(n => n.kind === "auth") ? run(id => g.node[id].kind !== "auth").Acceptance : null,
    helped, hurt, still: replies.length - helped.length - hurt.length,
  };
}
