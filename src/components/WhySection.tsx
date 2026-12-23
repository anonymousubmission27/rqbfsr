import { useMemo } from "react";
import { STATUS_NAME, discussionOf } from "../lib/discussion";
import { ASPECTS } from "../lib/model";
import { outcomeWord, type GraphNode } from "../lib/types";
import { whyOf, type Decisive, type PushRow, type Reply } from "../lib/why";
import { Links, Section, Txt, who, type Nav } from "./RoleView";

const n2 = (v: number) => v.toFixed(2);
/** Signed, with a true minus; what rounds to zero has no sign. */
const signed = (v: number) => (Math.abs(v) < 0.005 ? "0.00" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`);
const nameOf = (r: { thread: PushRow["thread"] }) => (r.thread ? who(r.thread) : "Meta-review");
const TOP = 4;

/** For the authors: why the graphs reach their outcome, down to the single arguments (see lib/why.ts). */
export default function WhySection({ paper, onText, onGraph }: Nav) {
  const w = useMemo(() => whyOf(paper), [paper]);
  if (!w) return null;
  const nav = { paper, onText, onGraph }, same = outcomeWord(w.accept) === paper.decision;
  const cells = w.rows.flatMap(r => ASPECTS.map(a => ({ r, a, v: r.push[a] }))).filter(c => (w.accept ? c.v : -c.v) >= 0.005).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 2);
  const max = Math.max(0.01, ...w.rows.flatMap(r => ASPECTS.map(a => Math.abs(r.push[a]))));
  const gain = w.noRebuttal == null ? 0 : w.acceptance - w.noRebuttal, flipped = w.noRebuttal != null && (w.noRebuttal >= 0.5) !== w.accept;
  const cell = (v: number) => ({ background: Math.abs(v) < 0.005 ? undefined : `color-mix(in srgb, var(${v > 0 ? "--sup" : "--att"}) ${Math.round(8 + 42 * Math.min(1, Math.abs(v) / max))}%, transparent)` });
  return (
    <Section title={`Why ${outcomeWord(w.accept)}`} hint="Computed on the graphs, not written by anyone.">
      <p className="why-lead">
        The graphs reach <b>{n2(w.acceptance)}</b>, so they predict <b className={w.accept ? "sup" : "att"}>{outcomeWord(w.accept)}</b>{same ? ", as the venue decided" : ""}.
        {cells.length > 0 && <> What {w.accept ? "raised" : "lowered"} the score most: {cells.map((c, i) => <span key={i}>{i > 0 && ", then "}<b>{c.a}</b> {c.r.thread ? `for ${nameOf(c.r)}` : "in the meta-review"} ({signed(c.v)})</span>)}.</>}
      </p>
      {!same && <p className="why-warn">The venue decided <b>{paper.decision}</b> instead. What follows explains the prediction of the graphs, not that decision.</p>}

      <h3>Where the score comes from</h3>
      <p className="muted hint">It starts at 0.50. Each criterion adds to it or takes from it; {w.rows.some(r => !r.thread) && w.rows.length > 1 ? "the reviewers together weigh as much as the meta-review" : "every thread weighs the same"}.</p>
      <div className="table-wrap"><table className="data pushes">
        <thead><tr><th>Thread</th>{ASPECTS.map(a => <th key={a} className="r">{a}</th>)}<th className="r">Total</th></tr></thead>
        <tbody>
          {w.rows.map(r => <tr key={r.thread?.i ?? "meta"}><td>{nameOf(r)}</td>{ASPECTS.map(a => <td key={a} className="r" style={cell(r.push[a])}>{signed(r.push[a])}</td>)}<td className="r"><b>{signed(r.total)}</b></td></tr>)}
          <tr className="sum"><td>0.50 and all of the above</td><td /><td /><td /><td className="r"><b>{n2(w.acceptance)}</b></td></tr>
        </tbody>
      </table></div>

      <h3>{w.accept ? "The points that helped most" : "The criticisms that weighed most"}</h3>
      <p className="muted hint">How the score would move without each one. They are left out one at a time, so the effects do not add up.</p>
      <div className="two">
        <Weighed title="From the reviewers" list={w.reviews} now={w.acceptance} {...nav} />
        <Weighed title="From the meta-review" list={w.meta} now={w.acceptance} {...nav} />
      </div>
      {w.packed.length > 0 && <div className="why-warn">
        <b>Many points together.</b> These criteria are at {w.accept ? "the top" : "the bottom"} and stay there whichever single {w.accept ? "point" : "criticism"} is left out, so none of them is in the lists above:
        <ul>{w.packed.map(x => <li key={`${x.thread?.i}${x.aspect}`}><b>{x.aspect}</b> {x.thread ? `for ${nameOf(x)}` : "in the meta-review"}: {x.n} {w.accept ? "points in favour" : "criticisms"}</li>)}</ul>
      </div>}

      {w.noRebuttal != null && <>
        <h3>What your replies changed</h3>
        <p className="why-lead">
          {Math.abs(gain) < 0.005 ? <>Without your replies the score would be the same, <b>{n2(w.noRebuttal)}</b>.</>
            : <>Without your replies the score would be <b>{n2(w.noRebuttal)}</b> ({outcomeWord(w.noRebuttal >= 0.5)}): they moved it by <b className={gain > 0 ? "sup" : "att"}>{signed(gain)}</b>{flipped ? ", enough to change the predicted outcome" : ""}.</>}
          {w.still > 0 && <> For <b>{w.still}</b> {w.still === 1 ? "criticism" : "criticisms"} the reply made little or no difference.</>}
        </p>
        <p className="muted hint">In the graph a reply that pushes back weakens the criticism, unless the reviewer answers it; agreeing with a criticism makes it stronger.</p>
        <div className="two">
          <Replies title="Criticisms your replies weakened most" list={w.helped} now={w.acceptance} empty="None." {...nav} />
          <Replies title="Criticisms your replies made stronger" list={w.hurt} now={w.acceptance} empty="None." {...nav} />
        </div>
      </>}
    </Section>
  );
}

function Weighed({ title, list, now, ...nav }: { title: string; list: Decisive[]; now: number } & Nav) {
  const status = new Map(discussionOf(nav.paper).points.filter(x => !x.strength).map(x => [x.node.id, x.status]));
  return (
    <Box title={title} n={list.length} empty="No single argument moves the score.">
      {list.slice(0, TOP).map(x => {
        const s = status.get(x.node.id);
        return <Item key={x.node.id} node={x.node} {...nav}>
          {x.thread && <span className="who">{who(x.thread)}</span>}
          <span><b>{signed(x.without - now)}</b> without it</span>
          {s && <span className={`status ${s}`}>{STATUS_NAME[s]}</span>}
        </Item>;
      })}
    </Box>
  );
}

function Replies({ title, list, now, empty, ...nav }: { title: string; list: Reply[]; now: number; empty: string } & Nav) {
  return (
    <Box title={title} n={list.length} empty={empty}>
      {list.slice(0, TOP).map(({ point, without }) => (
        <Item key={point.node.id} node={point.node} {...nav}>
          <span className="who">{who(point.thread)}</span>
          <span className={now > without ? "sup" : "att"}>your {point.replies.length === 1 ? "reply" : "replies"} {signed(now - without)}</span>
          <span className={`status ${point.status}`}>{STATUS_NAME[point.status]}</span>
        </Item>
      ))}
    </Box>
  );
}

function Box({ title, n, empty, children }: { title: string; n: number; empty: string; children: React.ReactNode }) {
  return <div className="why-box"><h4>{title}{n > TOP && <span className="muted"> · {TOP} of {n}</span>}</h4>{n ? <ol className="points">{children}</ol> : <p className="muted">{empty}</p>}</div>;
}

function Item({ node, children, ...nav }: { node: GraphNode; children: React.ReactNode } & Nav) {
  return <li className="point"><Txt text={node.text} {...nav} /><div className="point-facts">{children}<Links id={node.id} {...nav} /></div></li>;
}
