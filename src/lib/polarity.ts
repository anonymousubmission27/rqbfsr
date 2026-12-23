// Strengths and weaknesses of the reviewer arguments: a component written in the "Strengths:" field of a review is a
// strength; every other reviewer component (the other fields of the review, the reviewer's later replies) is a
// weakness. Authors and meta-review have no polarity.

import { splitFields } from "./markdown";
import { graphThreads, nodeId, parseTagged } from "./model";
import type { Paper } from "./types";

export type Polarity = "str" | "weak";
export const isPolList = (v: unknown): boolean => Array.isArray(v) && v.every(k => k === "str" || k === "weak");
export const POLARITY_NAME: Record<Polarity, string> = { str: "Strength", weak: "Weakness" };

// "Critical Strengths" is the name of the field in the ICLR 2027 form
export const STRENGTHS = /^(critical )?strengths?$/i;
const cache = new WeakMap<Paper, Record<string, Polarity>>();

/** Polarity of every reviewer component of a paper (node id -> "str" | "weak"). */
export function polarities(p: Paper): Record<string, Polarity> {
  let out = cache.get(p);
  if (out) return out;
  out = {};
  for (const t of graphThreads(p)) {
    for (const m of t.messages) {
      if (m.speaker === "author") continue;
      const fields = m.turn === 0 ? splitFields(m.text) : [{ label: null, text: m.text }];
      for (const f of fields) {
        const pol: Polarity = f.label && STRENGTHS.test(f.label) ? "str" : "weak";
        for (const seg of parseTagged(f.text)) if (seg.t === "ac") out[nodeId(m.tid, seg.ac)] = pol;
      }
    }
  }
  cache.set(p, out);
  return out;
}

export const polarityOf = (p: Paper, nid: string): Polarity | null => polarities(p)[nid] ?? null;
