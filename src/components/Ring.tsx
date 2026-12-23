import { memo, useId, useMemo } from "react";
import { evaluate } from "../lib/evaluation";
import { META, REVIEWERS_MEAN, graphIndex, ownerOf, reviewThreads, stanceId } from "../lib/model";
import type { Role } from "../lib/roles";
import { outcomeWord, type Paper, type RelationLabel } from "../lib/types";

// The two graphs of a paper drawn as a ring. Every sector is one thread: a reviewer (their arguments, the three criteria,
// the authors' replies) or the meta-review (its arguments and its own criteria). Dots are arguments, chords relations, and
// no chord ever leaves its sector. The program chair, who writes no argument, is the circle around all of them. In the middle, the value of what is lit. A role lights up what it looks at.

const R = 100;
type Side = "rev" | "auth" | "meta" | "asp";
interface Dot { id: string; x: number; y: number; side: Side; thread: number | "META" }
interface Chord { d: string; l: RelationLabel; thread: number | "META"; auth: boolean }
interface Arc { side: Side; thread: number | "META"; d: string; key: string }
/** text: the path under the name, read from left to right also in the lower half; line: what is left of the sector around it */
interface Tag { thread: number | "META"; label: string; text: string; line: string }

const at = (a: number, r: number): [number, number] => [+(r * Math.sin(a)).toFixed(2), +(-r * Math.cos(a)).toFixed(2)];

/** Radius of the circle of the program chair, and half the opening left for its name. */
const CHAIR = R + 29, NAME = 0.27;
/** Radius of the names of the threads, written in a line that follows their sector. */
const NAMES = R + 17;
/** Arc from angle a to angle b (clockwise if b > a). */
const arcPath = (a: number, b: number, r: number) => { const [x0, y0] = at(a, r), [x1, y1] = at(b, r); return `M${x0} ${y0}A${r} ${r} 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${b > a ? 1 : 0} ${x1} ${y1}`; };

function build(p: Paper) {
  const g = graphIndex(p), nodes = Object.values(g.node);
  const reviews = reviewThreads(p);
  const sectors = [
    ...reviews.map((t, k) => ({ thread: t.i as number | "META", label: `R${k + 1}`, sides: (["rev", "asp", "auth"] as Side[]) })),
    { thread: "META" as const, label: "Meta-review", sides: (["meta", "asp"] as Side[]) },
  ].map(x => ({ ...x, groups: x.sides.map(side => ({ side, list: nodes.filter(n => n.kind === side && n.thread === x.thread && !n.leak) })).filter(q => q.list.length) }))
    .filter(x => x.groups.some(q => q.side !== "asp"));
  // a criterion takes the room of three arguments; every sector has a minimum width, to stay readable
  const size = (q: { side: Side; list: unknown[] }) => q.list.length * (q.side === "asp" ? 3 : 1);
  const IN = 0.045, GAP = 0.2;
  const weight = (x: (typeof sectors)[number]) => Math.max(16, x.groups.reduce((k, q) => k + size(q), 0));
  const free = 2 * Math.PI - sectors.reduce((k, x) => k + GAP + IN * (x.groups.length - 1), 0), total = sectors.reduce((k, x) => k + weight(x), 0) || 1;
  const dots: Dot[] = [], arcs: Arc[] = [], tags: Tag[] = [], angle = new Map<string, number>();
  let a = GAP / 2;
  for (const x of sectors) {
    const start = a, unit = free * weight(x) / total / x.groups.reduce((k, q) => k + size(q), 0);
    for (const q of x.groups) {
      const w = unit * size(q);
      q.list.forEach((n, i) => {
        const t = a + w * (i + 0.5) / q.list.length, [px, py] = at(t, R);
        angle.set(n.id, t);
        dots.push({ id: n.id, x: px, y: py, side: q.side, thread: x.thread });
      });
      const [x0, y0] = at(a, R + 7), [x1, y1] = at(a + w, R + 7);
      arcs.push({ side: q.side, thread: x.thread, key: `${x.thread}${q.side}`, d: `M${x0} ${y0}A${R + 7} ${R + 7} 0 ${w > Math.PI ? 1 : 0} 1 ${x1} ${y1}` });
      a += w + IN;
    }
    a -= IN;
    const mid = (start + a) / 2, half = (x.label.length * 2.6 + 4) / NAMES, low = Math.cos(mid) < 0, side = (a - start) / 2 - half;
    tags.push({ thread: x.thread, label: x.label, text: low ? arcPath(mid + 0.5, mid - 0.5, NAMES + 3.2) : arcPath(mid - 0.5, mid + 0.5, NAMES - 3.2),
      line: side > 0.03 ? arcPath(start, start + side, NAMES) + arcPath(a - side, a, NAMES) : "" });
    a += GAP;
  }
  const chords: Chord[] = [];
  for (const e of g.edges) {
    const s = angle.get(e.s), t = angle.get(e.t);
    if (s == null || t == null) continue;
    const [x0, y0] = at(s, R - 4), [x1, y1] = at(t, R - 4);
    // the wider the chord, the deeper it goes; the middle stays free for the value
    const deep = 0.9 - 0.45 * Math.min(1, Math.abs(s - t) / 1.4), [cx, cy] = at((s + t) / 2, R * deep);
    const n = g.node[e.s];
    chords.push({ d: `M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}`, l: e.l, thread: n.thread as number | "META", auth: n.kind === "auth" || g.node[e.t].kind === "auth" });
  }
  const v = evaluate(p, g);
  return { dots, arcs, tags, chords, v, owner: new Map(reviews.map(t => [t.i, ownerOf(t)])) };
}

interface Props { paper: Paper; role?: Role | null; reviewer?: number | null; labels?: boolean; /** in the middle, the decision of the venue instead of the predicted one */ decided?: boolean; className?: string }

function Ring({ paper, role = null, reviewer = null, labels = false, decided = false, className = "" }: Props) {
  const { dots, arcs, tags, chords, v, owner } = useMemo(() => build(paper), [paper]);
  // the program chair, in the ring with the names: the threads go out, only the circle around them and the decision stay
  const chair = role === "chair" && labels, all = !chair && (role == null || role === "external" || role === "chair");
  const lit = (thread: number | "META") => !chair && (all || (role === "meta" ? thread === "META" : thread !== "META" && (role !== "reviewer" || reviewer == null || thread === reviewer)));
  const dim = (on: boolean) => (on ? "" : " dim");
  const [value, what] = all ? [v.Acceptance, "acceptance"]
    : role === "meta" ? [v[stanceId(META)], "meta-review"]
    : role === "reviewer" && reviewer != null ? [v[stanceId(owner.get(reviewer) ?? "")], "this reviewer"]
    : [v[REVIEWERS_MEAN], "reviewers"];
  const yes = decided ? paper.decision === "Accept" : value != null && value >= 0.5;
  const pad = labels ? 44 : 12, name = useId();
  const outcome = chair && !decided ? "" : yes ? " yes" : " no";
  return (
    <svg className={`ring ${className}`} viewBox={`${-R - pad} ${-R - pad} ${2 * (R + pad)} ${2 * (R + pad)}`} role="img"
      aria-label={`The graphs of the paper as a ring: ${dots.filter(d => d.side !== "asp").length} arguments, ${chords.length} relations${labels && value != null ? `; ${`${outcomeWord(yes)}, ${decided ? "final decision" : `${what} ${value.toFixed(2)}`}`}` : ""}`}>
      {labels && <circle r={CHAIR} className={`ring-disc${chair ? outcome : ""}`} />}
      <g fill="none">{chords.map((c, i) => <path key={i} d={c.d} className={`chord ${c.l}${dim(lit(c.thread) && (role !== "author" || c.auth))}`} />)}</g>
      {arcs.map(x => <path key={x.key} d={x.d} className={`arc ${x.side}${dim(lit(x.thread))}`} />)}
      {dots.map(d => <circle key={d.id} cx={d.x} cy={d.y} r={d.side === "asp" ? 3.2 : 2} className={`rdot ${d.side}${dim(lit(d.thread))}`} />)}
      {labels && tags.map((x, i) => (
        <g key={x.label} className={`ring-name${dim(lit(x.thread))}`}>
          <path d={x.line} /><path id={`${name}${i}`} className="on" d={x.text} />
          <text textAnchor="middle"><textPath href={`#${name}${i}`} startOffset="50%">{x.label}</textPath></text>
        </g>
      ))}
      {labels && <g className={`ring-chair${chair ? ` decides${outcome}` : ""}${dim(all || chair)}`}>
        <path d={arcPath(NAME, 2 * Math.PI - NAME, CHAIR)} />
        <path id={name} className="on" d={arcPath(-NAME, NAME, CHAIR - 3)} />
        <text textAnchor="middle"><textPath href={`#${name}`} startOffset="50%">Program chair</textPath></text>
      </g>}
      {labels && (chair && !decided
        ? <><text className="ring-value" textAnchor="middle" y={4}>?</text><text className="ring-what" textAnchor="middle" y={17}>your decision</text></>
        : value != null && <><text className={`ring-value${yes ? " yes" : " no"}`} textAnchor="middle" y={4}>{outcomeWord(yes)}</text><text className="ring-what" textAnchor="middle" y={17}>{decided ? "final decision" : `${what} ${value.toFixed(2)}`}</text></>)}
    </svg>
  );
}
export default memo(Ring);
