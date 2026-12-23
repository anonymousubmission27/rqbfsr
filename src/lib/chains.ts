// Chains of support / attack through a node, one by one.
//
// "out": from the node along the outgoing edges until a node with no further (visible) outgoing edge, usually
//        Acceptance; the net effect is the effect of the node on the last node of the chain.
// "in":  from a node with no further incoming edge down to the selected node; the net effect is the effect of
//        the first node of the chain on the selected node.
// The net effect is the product of the signs: support = +1, attack = -1 (attacking an attacker supports).
// Cycles are cut (a node never repeats in a chain) and the enumeration stops at LIMIT chains or MAX_DEPTH edges.

import { edgeOn } from "./graph";
import type { GraphEdge, GraphFilters, GraphIndex, RelationLabel } from "./types";

export type ChainDir = "out" | "in";

export interface Chain {
  /** nodes in reading order (source -> target) */
  nodes: string[];
  /** edges in reading order */
  edges: GraphEdge[];
  /** net effect of the first node on the last one */
  effect: RelationLabel;
}

export interface ChainSet {
  chains: Chain[];
  /** true when the enumeration stopped at the limits */
  truncated: boolean;
}

const LIMIT = 300;
const MAX_DEPTH = 16;

export function chainsThrough(g: GraphIndex, id: string, dir: ChainDir, f: GraphFilters): ChainSet {
  const chains: Chain[] = [];
  let truncated = false;
  const path: GraphEdge[] = [];
  const onPath = new Set([id]);
  const next = (n: string) => ((dir === "out" ? g.out[n] : g.inc[n]) ?? []).filter(e => edgeOn(e, f));
  const other = (e: GraphEdge) => (dir === "out" ? e.t : e.s);

  const record = () => {
    if (!path.length) return;
    const edges = dir === "out" ? [...path] : [...path].reverse();
    const nodes = [edges[0].s, ...edges.map(e => e.t)];
    const negative = edges.filter(e => e.l === "a").length % 2 === 1;
    chains.push({ nodes, edges, effect: negative ? "a" : "s" });
  };

  const walk = (n: string) => {
    if (chains.length >= LIMIT) { truncated = true; return; }
    const options = next(n).filter(e => !onPath.has(other(e)));
    if (!options.length || path.length >= MAX_DEPTH) {
      if (path.length >= MAX_DEPTH && options.length) truncated = true;
      record();
      return;
    }
    for (const e of options) {
      const m = other(e);
      path.push(e);
      onPath.add(m);
      walk(m);
      onPath.delete(m);
      path.pop();
      if (chains.length >= LIMIT) { truncated = true; return; }
    }
  };
  walk(id);
  chains.sort((a, b) => a.edges.length - b.edges.length);
  return { chains, truncated };
}
