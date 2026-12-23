// Export of the graphs of a paper in the .apx text format: arg(name, weight), att(a, b), support(a, b).
//   - names without "_": M1 for the arguments of the meta-review, metaSoundness for its criteria; the arguments and the
//     criteria of a thread are prefixed with the reviewer (5KVn1RAC3 for 1_RAC3 of Reviewer_5KVn, 5KVnSoundness);
//   - weight = initial strength; first the arguments with their relations, then the criteria with the relations to them;
//   - what is hidden in the graph (meta-review, authors, reviewers, strengths or weaknesses) is left out;
//   - stances and Acceptance are means of the criteria, not arguments: only written as comments (%).

import { DEFAULT_ASPECT_WEIGHTS, fmtScore, graphIndex, scoreOf, toAspect, type AspectWeights, type MetaScore } from "./model";
import type { Polarity } from "./polarity";
import type { GraphEdge, GraphNode, Paper, RelationLabel } from "./types";

function exportName(p: Paper, n: GraphNode): string {
  if (n.kind === "asp") return n.id.replace(/^Reviewer_/, "").replace(/[^A-Za-z0-9]/g, "");
  if (n.kind === "meta") return n.label.replace(/_/g, "");
  const t = p.threads.find(x => x.i === n.thread);
  const thread = t ? t.messages[0].tid.split("|")[0] : "";
  return `${thread.replace(/^Reviewer_/, "")}${n.label}`.replace(/[^A-Za-z0-9]/g, "");
}

export interface ApxExport {
  text: string;
  /** nodes without a score in the chosen column, exported with weight 0 */
  missing: string[];
}

export function toApx(
  p: Paper, col: string, scoreCols: string[], withMeta = true, withAuthors = true, hidden: readonly number[] = [],
  meta: MetaScore = "fixed", aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS, hidePol: readonly Polarity[] = [],
): ApxExport {
  const g = graphIndex(p, withMeta, withAuthors, hidden, hidePol);
  const ids = Object.keys(g.node).filter(id => g.node[id].kind !== "stance" && g.node[id].kind !== "dec");
  const criteria = ids.filter(id => g.node[id].kind === "asp");
  const args = ids.filter(id => g.node[id].kind !== "asp")
    .sort((a, b) => Number(g.node[b].kind === "meta") - Number(g.node[a].kind === "meta"));
  const names = new Map(ids.map(id => [id, exportName(p, g.node[id])]));
  if (new Set(names.values()).size !== names.size) throw new Error("Duplicate export names");
  const missing: string[] = [];
  const weight = (id: string) => {
    const v = scoreOf(p, id, col, scoreCols, meta, aspW);
    if (v == null) missing.push(id);
    return fmtScore(v ?? 0);
  };
  const rel = (list: GraphEdge[], l: RelationLabel, f: string) =>
    list.filter(e => e.l === l).map(e => `${f}(${names.get(e.s)}, ${names.get(e.t)}).`);
  const inner = g.edges.filter(e => !toAspect(e));
  const aspect = g.edges.filter(toAspect);
  const text = [
    args.map(id => `arg(${names.get(id)}, ${weight(id)}).`).join("\n"),
    [...rel(inner, "a", "att"), ...rel(inner, "s", "support")].join("\n"),
    criteria.map(id => `arg(${names.get(id)}, ${weight(id)}).`).join("\n"),
    [...rel(aspect, "s", "support"), ...rel(aspect, "a", "att")].join("\n"),
    "% stance of a thread = 0.4 Soundness + 0.2 Presentation + 0.4 Contribution\n% Acceptance = mean of the reviewers' stances and of the meta-review's, half each",
  ].filter(Boolean).join("\n\n") + "\n";
  return { text, missing };
}

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
