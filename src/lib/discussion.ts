// The discussion of a paper read from its argument graphs: every point of a review with the replies of the authors and the
// reaction of the reviewer, and the arguments of the meta-review with the criteria they act on.

import { splitFields } from "./markdown";
import { graphIndex, nodeId, parseTagged, reviewThreads } from "./model";
import { STRENGTHS } from "./polarity";
import type { GraphNode, Paper, RelationLabel, Thread } from "./types";

/** contested: a reaction attacks a reply; accepted: the reactions only support; replied: no reaction; open: no reply */
export type Status = "contested" | "open" | "replied" | "accepted";
export const STATUSES: Status[] = ["contested", "open", "replied", "accepted"];
export const STATUS_NAME: Record<Status, string> = {
  contested: "Still contested", open: "No reply", replied: "Replied", accepted: "Reply accepted",
};

export interface Linked { node: GraphNode; l: RelationLabel }
export interface Point {
  node: GraphNode;
  thread: Thread;
  strength: boolean;
  weight: number;
  replies: (Linked & { reactions: Linked[] })[];
  status: Status;
}
export interface MetaPoint { node: GraphNode; weight: number; criteria: { name: string; l: RelationLabel }[] }
export interface Discussion { points: Point[]; meta: MetaPoint[] }

const cache = new WeakMap<Paper, Discussion>();

export function discussionOf(p: Paper): Discussion {
  const hit = cache.get(p);
  if (hit) return hit;
  const g = graphIndex(p);
  const weight = (id: string) => p.scores?.[id]?.[0] ?? 0;
  const inc = (id: string) => (g.inc[id] ?? []).map(e => ({ node: g.node[e.s], l: e.l, k: e.k }));
  const out = (id: string) => (g.out[id] ?? []).map(e => ({ node: g.node[e.t], l: e.l, k: e.k }));
  const points: Point[] = [];
  for (const t of reviewThreads(p)) {
    const m = t.messages[0];
    for (const f of splitFields(m.text)) {
      if (f.label && /summary$/i.test(f.label)) continue; // what the paper does: neither a strength nor a criticism
      for (const seg of parseTagged(f.text)) {
        const node = seg.t === "ac" ? g.node[nodeId(m.tid, seg.ac)] : undefined;
        if (!node) continue;
        const replies = inc(node.id).filter(e => e.k === "thread" && e.node.kind === "auth").map(e => ({
          node: e.node, l: e.l,
          reactions: inc(e.node.id).filter(r => r.k === "thread" && r.node.kind === "rev" && r.node.turn > 0).map(({ node: n, l }) => ({ node: n, l })),
        }));
        const re = replies.flatMap(r => r.reactions);
        points.push({
          node, thread: t, strength: !!f.label && STRENGTHS.test(f.label), weight: weight(node.id), replies,
          status: !replies.length ? "open" : !re.length ? "replied" : re.some(r => r.l === "a") ? "contested" : "accepted",
        });
      }
    }
  }
  const meta = Object.values(g.node).filter(n => n.kind === "meta" && !n.leak).map((node): MetaPoint => ({
    node, weight: p.scores?.[node.id]?.[0] ?? 1, criteria: out(node.id).map(e => ({ name: e.node.label, l: e.l })),
  }));
  const d = { points, meta };
  cache.set(p, d);
  return d;
}
