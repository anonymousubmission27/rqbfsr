import { splitFields } from "./markdown";
import { graphThreads, nodeId, parseTagged } from "./model";
import type { Paper } from "./types";

export type Polarity = "str" | "weak";

export const STRENGTHS = /^(critical )?strengths?$/i;
const cache = new WeakMap<Paper, Record<string, Polarity>>();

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
