// Values of the two graphs, as in the evaluation of the project: every argument starts at its
// annotated strength, every criterion at 0.5, and a gradual semantics gives the final strengths; the stances and the
// Acceptance are weighted means of them (see model.ts).
//
// Semantics: DReLU with the δsum aggregation, gamma 1, epsilon 0.01 ("drl", "max" in argsem/solver.py). With the
// meta-review it is the one that the cross-validation of the project picks most often for Qwen2.5-32B.
import { ASPECTS, DEFAULT_ASPECT_WEIGHTS, META, criterionId, scoreOf, stanceId, type Aspect, type AspectWeights } from "./model";
import type { GraphIndex, Paper, RelationLabel } from "./types";

export const EVAL_SEMANTICS = "DReLU δsum";
const EPSILON = 0.01, MAX_ITER = 2000;

/** Final strength of every node; 3 decimals, as the solver. */
export function solve(base: Map<string, number>, edges: { s: string; t: string; l: RelationLabel }[]): Record<string, number> {
  const sup = new Map<string, string[]>(), att = new Map<string, string[]>();
  for (const e of edges) {
    const m = e.l === "a" ? att : sup;
    const list = m.get(e.t);
    if (list) list.push(e.s); else m.set(e.t, [e.s]);
  }
  const sum = (ids: string[] | undefined, v: Map<string, number>) => (ids ?? []).reduce((k, id) => k + v.get(id)!, 0);
  let v = base;
  for (let t = 1; ; t++) {
    const next = new Map<string, number>();
    let still = true;
    for (const [id, tau] of base) {
      const p = sum(sup.get(id), v), m = sum(att.get(id), v), d = p - m;
      const delta = p + m === 0 ? 0 : d * Math.abs(d) / (p + m);
      const x = (Math.max(-1, Math.min(1, 2 * tau - 1 + delta)) + 1) / 2;
      if (Math.abs(x - v.get(id)!) > EPSILON) still = false;
      next.set(id, x);
    }
    v = next;
    if ((t > 2 && still) || t >= MAX_ITER) break;
  }
  return Object.fromEntries([...v].map(([id, x]) => [id, Number(x.toFixed(3))]));
}

/** The strengths with the means above them: stances, mean of the reviewers, Acceptance. */
export function withMeans(g: GraphIndex, strength: Record<string, number>): Record<string, number> {
  const v = { ...strength };
  // in the order of g.means every source comes before what it is averaged into
  for (const { s, t, w } of g.means) v[t] = (v[t] ?? 0) + w * (v[s] ?? 0);
  if (!g.means.some(m => m.t === "Acceptance")) delete v.Acceptance;
  return v;
}

/** Final value of every node of the graph. */
export function evaluate(p: Paper, g: GraphIndex, aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS): Record<string, number> {
  const base = new Map<string, number>();
  for (const n of Object.values(g.node)) {
    if (n.kind !== "stance" && n.kind !== "dec") base.set(n.id, scoreOf(p, n.id, "argument", ["argument"], "argument", aspW) ?? 0.5);
  }
  return withMeans(g, solve(base, g.edges));
}

export interface Judgement { criteria: Record<Aspect, number>; stance: number }
/** Criteria and stance of a reviewer (owner: see ownerOf) or of the meta-review ("meta"); null when not in the graph. */
export function judgement(v: Record<string, number>, owner: string = META): Judgement | null {
  const stance = v[stanceId(owner)];
  if (stance == null) return null;
  return { stance, criteria: Object.fromEntries(ASPECTS.map(a => [a, v[criterionId(owner, a)]])) as Record<Aspect, number> };
}
