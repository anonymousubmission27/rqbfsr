import { useMemo, useState, type ReactNode } from "react";
import { mean } from "../lib/data";
import { STATUSES, STATUS_NAME, discussionOf, type Linked, type MetaPoint, type Point, type Status } from "../lib/discussion";
import { formOf, prettySignature, ratingScale, scoreNumber } from "../lib/forum";
import { evaluate, judgement } from "../lib/evaluation";
import { ASPECTS, REVIEWERS_MEAN, criterionId, graphIndex, ownerOf, reviewThreads } from "../lib/model";
import type { Role } from "../lib/roles";
import { semColor } from "../lib/semantics";
import type { Paper, Thread } from "../lib/types";
import { Covered } from "./PaperPage";
import Ring from "./Ring";
import SourceNote from "./SourceNote";
import TaggedText from "./TaggedText";
import WhySection from "./WhySection";

interface Props {
  role: Role;
  paper: Paper;
  /** thread of the reviewer (role "reviewer"); null: all of them */
  reviewer: number | null;
  covered: boolean;
  onReveal: () => void;
  hrefReviewer: (i: number | null) => string;
  onText: (nid: string) => void;
  /** absent: there is no graph page */
  onGraph?: (nid: string) => void;
}
export type Nav = Pick<Props, "paper" | "onText" | "onGraph">;

const num = (v: number | null, d = 1) => (v == null ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: d }));
export const who = (t: Thread) => prettySignature(t.name);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const byWeight = (a: Point, b: Point) => b.weight - a.weight;
const byStatus = (a: Point, b: Point) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || byWeight(a, b);

export default function RoleView(p: Props) {
  const d = useMemo(() => discussionOf(p.paper), [p.paper]);
  const V = { meta: MetaRole, chair: ChairRole, reviewer: ReviewerRole, author: AuthorRole, external: ExternalRole }[p.role];
  return (
    <div className="role-view">
      <div className="role-head">
        <Ring paper={p.paper} role={p.role} reviewer={p.reviewer} />
        <h1 className="page-title">{p.paper.title}</h1>
      </div>
      <V {...p} points={d.points} metaPoints={d.meta} />
      <p className="muted footnote">Arguments, strengths and relations were annotated by Qwen2.5-32B. The status of a criticism is read from those relations: it is not something the reviewer declared.</p>
      <SourceNote id={p.paper.paper_id} />
    </div>
  );
}
type RoleProps = Props & { points: Point[]; metaPoints: MetaPoint[] };

// ---------- meta-reviewer

function MetaRole({ paper, metaPoints, onText, onGraph }: RoleProps) {
  const nav = { paper, onText, onGraph };
  const v = valuesOf(paper), m = judgement(v), mean = v[REVIEWERS_MEAN];
  const sorted = [...metaPoints].sort((a, b) => b.weight - a.weight);
  const on = (a: string) => sorted.filter(x => x.criteria.some(c => c.name === a)), free = sorted.filter(x => !x.criteria.length);
  return (
    <>
      <p className="summary">
        The meta-review makes <b>{count(metaPoints.length, "argument", "arguments")}</b>, which put its stance at <b>{n2(m?.stance)}</b>.
        {mean != null && <> The reviewers stand at <b>{n2(mean)}</b> on average: {(mean >= 0.5) === ((m?.stance ?? 0.5) >= 0.5) ? "both on the same side" : "they lean the other way"}.</>}
      </p>
      <Section title="Where it stands next to the reviewers" hint="The meta-review is a graph of its own. No relation links it to the reviews: they only meet in the acceptance score."><StanceTable paper={paper} meta /></Section>
      {ASPECTS.map(a => {
        const list = on(a);
        return (
          <Section key={a} title={`${a}: ${n2(m?.criteria[a])}`}>
            {!list.length ? <p className="muted">No argument acts on it: it stays at 0.5.</p> : (
              <div className="sides">
                {(["s", "a"] as const).map(l => {
                  const side = list.filter(x => x.criteria.some(c => c.name === a && c.l === l));
                  return side.length > 0 && (
                    <div key={l} className={`side ${l}`}>
                      <h4>{l === "s" ? "In support" : "Against"} <span className="n">{side.length}</span></h4>
                      {side.map(x => <MetaItem key={x.node.id} m={x} {...nav} />)}
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
        );
      })}
      {free.length > 0 && <Section title="On no criterion" hint="These arguments do not move the stance.">{free.map(x => <MetaItem key={x.node.id} m={x} {...nav} />)}</Section>}
    </>
  );
}

function MetaItem({ m, ...nav }: { m: MetaPoint } & Nav) {
  return (
    <div className="linked"><Txt text={m.node.text} {...nav} />
      <div className="point-facts"><span>strength {num(m.weight, 2)}</span><Links id={m.node.id} {...nav} /></div></div>
  );
}

// ---------- program chair

function ChairRole({ paper, points, covered, onReveal, onText, onGraph }: RoleProps) {
  const r = reviewThreads(paper).map(t => t.rating[1]).filter((x): x is number => x != null);
  const weak = points.filter(x => !x.strength), pending = weak.filter(x => x.status === "contested" || x.status === "open");
  return (
    <>
      <p className="summary">
        {r.length > 0 && <>Ratings go from <b>{Math.min(...r)}</b> to <b>{Math.max(...r)}</b> (scale {ratingScale(paper.year).min}–{ratingScale(paper.year).max}), mean <b>{num(mean(r))}</b>. </>}
        After the rebuttal, <b>{pending.length}</b> of {weak.length} criticisms and questions are still open.
      </p>
      <Section title="The reviewers side by side"><ReviewerTable paper={paper} points={points} /></Section>
      <Section title="Where each thread stands" hint={STANCE_HINT}><StanceTable paper={paper} meta /></Section>
      <Section title="To weigh before deciding" hint="Still contested or without a reply. Contested first, then by strength.">
        <PointList points={[...pending].sort(byStatus)} paper={paper} onText={onText} onGraph={onGraph} empty="Nothing open: every point got a reply that was not contested." />
      </Section>
      {paper.metareview && <Section title="Meta-review"><MetaText paper={paper} onText={onText} onGraph={onGraph} /></Section>}
      <Section title="Decision">{covered ? <Covered onReveal={onReveal} /> : <Outcome paper={paper} />}</Section>
    </>
  );
}

// ---------- reviewer

function ReviewerRole({ paper, points, reviewer, hrefReviewer, onText, onGraph }: RoleProps) {
  const nav = { paper, onText, onGraph };
  const reviews = reviewThreads(paper), t = reviews.find(x => x.i === reviewer) ?? null;
  if (!reviews.length) return <p>This paper has no reviews.</p>;
  const j = t && judgement(valuesOf(paper), ownerOf(t));
  const mine = t ? points.filter(x => x.thread.i === t.i) : points, weak = mine.filter(x => !x.strength), others = points.filter(x => t && x.thread.i !== t.i && !x.strength);
  const rows = !t ? [] : formOf(paper).map(s => {
    const of = (x: Thread) => scoreNumber(x.messages[0].review_scores?.[s.key]);
    return { ...s, mine: of(t), others: mean(reviews.filter(x => x !== t).map(of)) };
  }).filter(x => x.mine != null);
  return (
    <>
      <div className="which" role="group" aria-label="Reviewer">
        <a href={hrefReviewer(null)} aria-current={t ? undefined : "true"}>All reviewers</a>
        {reviews.map(x => <a key={x.i} href={hrefReviewer(x.i)} aria-current={x === t ? "true" : undefined}>{who(x)}</a>)}
      </div>
      <p className="summary">
        {t ? `${who(t)} raises` : `The ${count(reviews.length, "reviewer raises", "reviewers raise")}`} <b>{count(weak.length, "criticism or question", "criticisms and questions")}</b>; the authors reply to <b>{weak.filter(x => x.status !== "open").length}</b>.
        {j && <> The discussion leaves this reviewer at <b>{n2(j.stance)}</b>, {j.stance >= 0.5 ? "on the side of acceptance" : "on the side of rejection"}.</>}
      </p>
      {t && <Section title="Scores next to the other reviewers">
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Score</th><th className="r">{who(t)}</th><th className="r">Mean of the others</th><th className="r">Scale</th></tr></thead>
          <tbody>{rows.map(x => <tr key={x.key}><td>{x.label}</td><td className="r"><b>{x.mine}</b></td><td className="r">{num(x.others)}</td><td className="r muted">{x.min}–{x.max}</td></tr>)}</tbody>
        </table></div>
      </Section>}
      <Section title="Where each reviewer stands" hint={STANCE_HINT}><StanceTable paper={paper} meta={false} mine={t?.i} /></Section>
      <Section title="Your criticisms and questions, and what came back"><PointList points={[...weak].sort(byStatus)} {...nav} filter reviewers={!t} empty="No criticism annotated in this review." /></Section>
      <Section title="The strengths you pointed out"><PointList points={mine.filter(x => x.strength).sort(byWeight)} {...nav} empty="No strength annotated in this review." /></Section>
      {t && <Section title="What the other reviewers criticised"><PointList points={others.sort(byWeight)} {...nav} empty="The other reviewers have no annotated criticism." /></Section>}
    </>
  );
}

// ---------- author

function AuthorRole({ paper, points, onText, onGraph }: RoleProps) {
  const nav = { paper, onText, onGraph };
  const weak = points.filter(x => !x.strength), n = (s: Status) => weak.filter(x => x.status === s).length;
  return (
    <>
      <p className="summary">
        You received <b>{count(weak.length, "criticism or question", "criticisms and questions")}</b> from {count(reviewThreads(paper).length, "reviewer", "reviewers")}.
        {" "}For <b>{n("accepted")}</b> the reply was accepted, <b>{n("contested")}</b> are still contested, <b>{n("open")}</b> got no reply.
      </p>
      <WhySection {...nav} />
      <Section title="Criticisms and questions received"><PointList points={[...weak].sort(byStatus)} {...nav} filter reviewers empty="No criticism annotated." /></Section>
      <Section title="Strengths the reviewers saw"><PointList points={points.filter(x => x.strength).sort(byWeight)} {...nav} empty="No strength annotated." /></Section>
      <Section title="Where each reviewer stands" hint={STANCE_HINT}><StanceTable paper={paper} meta={false} /></Section>
      <Section title="Decision"><Outcome paper={paper} /></Section>
    </>
  );
}

// ---------- external viewer

function ExternalRole({ paper, points, onText, onGraph }: RoleProps) {
  const nav = { paper, onText, onGraph };
  const v = valuesOf(paper).Acceptance, says = v >= 0.5 ? "Accept" : "Reject";
  const top = (s: boolean) => points.filter(x => x.strength === s).sort(byWeight).slice(0, 5);
  return (
    <>
      <p className="summary"><Outcome paper={paper} inline />, after {count(reviewThreads(paper).length, "review", "reviews")} and {count(paper.threads.reduce((k, t) => k + t.messages.length, 0), "message", "messages")} in all.{paper.primary_area && <> Topic: {paper.primary_area}.</>}</p>
      <p className="summary">The two graphs give an acceptance score of <b>{n2(v)}</b>, which predicts {says === "Accept" ? "acceptance" : "rejection"}{says === paper.decision ? ", as the venue decided" : ": the venue decided otherwise"}.</p>
      {paper.abstract?.trim() && <Section title="Abstract"><div className="prose"><Txt text={paper.abstract} {...nav} /></div></Section>}
      <Section title="The reviewers side by side"><ReviewerTable paper={paper} points={points} /></Section>
      <Section title="From the two graphs to the acceptance score" hint={STANCE_HINT}><StanceTable paper={paper} meta /></Section>
      <div className="two">
        <Section title="Strongest points in favour"><PointList points={top(true)} {...nav} empty="None annotated." /></Section>
        <Section title="Strongest criticisms"><PointList points={top(false)} {...nav} empty="None annotated." /></Section>
      </div>
      {paper.metareview && <Section title="Meta-review"><MetaText {...nav} /></Section>}
    </>
  );
}

// ---------- shared parts

const n2 = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(2));
const valuesOf = (p: Paper) => evaluate(p, graphIndex(p));
const STANCE_HINT = "Computed from the annotated arguments, from 0 (reject) to 1 (accept); not declared by anyone. Stance = 0.4 soundness + 0.2 presentation + 0.4 contribution.";

/** Criteria and stance of every thread; with the meta-review, also the acceptance score of the paper. */
function StanceTable({ paper, meta, mine }: { paper: Paper; meta: boolean; mine?: number }) {
  const v = valuesOf(paper), mr = meta && paper.metareview ? judgement(v) : null, mean = v[REVIEWERS_MEAN];
  const reviews = reviewThreads(paper).map(t => ({ t, j: judgement(v, ownerOf(t)) }));
  const own = reviews.filter(x => x.j);
  const avg = (a: string) => own.reduce((k, x) => k + v[criterionId(ownerOf(x.t), a)], 0) / own.length;
  const row = (key: string, name: string, cls: string, stance: number | null | undefined, crit: ((a: (typeof ASPECTS)[number]) => number) | null) => (
    <tr key={key} className={cls}>
      <td>{name}</td>
      {ASPECTS.map(a => <td key={a} className="r">{crit ? n2(crit(a)) : ""}</td>)}
      <td className="wide"><span className="level"><span className="track" aria-hidden="true">{stance != null && <span style={{ width: `${100 * stance}%`, background: semColor(stance).bg }} />}</span><b>{n2(stance)}</b></span></td>
    </tr>
  );
  return (
    <div className="table-wrap"><table className="data stances">
      <thead><tr><th>Thread</th>{ASPECTS.map(a => <th key={a} className="r">{a}</th>)}<th className="wide">Stance</th></tr></thead>
      <tbody>
        {reviews.map(({ t, j }) => row(String(t.i), who(t), t.i === mine ? "mine" : "", j?.stance, j && (a => j.criteria[a])))}
        {own.length > 0 && row("mean", "Mean of the reviewers", "sum", mean, avg)}
        {mr && row("meta", "Meta-review", "metarow", mr.stance, a => mr.criteria[a])}
        {mr && own.length > 0 && row("acc", "Acceptance: half and half", "sum", v.Acceptance, null)}
      </tbody>
    </table></div>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <section className="sec"><h2>{title}</h2>{hint && <p className="muted hint">{hint}</p>}{children}</section>;
}

function Outcome({ paper, inline }: { paper: Paper; inline?: boolean }) {
  const o = <span className={`outcome ${paper.decision}`}>{paper.decision}</span>;
  return inline ? o : <p>{o}</p>;
}

function MetaText({ paper, onText, onGraph }: Nav) {
  const g = graphIndex(paper), mr = paper.metareview!;
  return (
    <div className="prose hl">
      <TaggedText text={mr.text.replace(/^Metareview:\s*/i, "")} tid={mr.tid} g={g} score={none} aspect={none} onOpen={onGraph ?? onText} openTo={onGraph ? undefined : "open in the discussion"} />
    </div>
  );
}
const none = () => null;

export function Txt({ text, paper }: { text: string } & Nav) {
  return <TaggedText text={text} tid="" g={graphIndex(paper)} score={none} aspect={none} onOpen={none} />;
}

export function Links({ id, onText, onGraph }: { id: string } & Nav) {
  return (
    <span className="links">
      <button className="link-btn" onClick={() => onText(id)}>in the discussion</button>
      {onGraph && <button className="link-btn" onClick={() => onGraph(id)}>in the graph</button>}
    </span>
  );
}

/** A rating as in the list of the papers: from red (lowest of the scale) to green. */
function RatingTile({ v, min, max }: { v: number | null; min: number; max: number }) {
  const c = v == null ? null : semColor((v - min) / (max - min));
  return <b className="rating-tile" style={c ? { background: c.bg, color: c.ink } : undefined}>{v ?? "–"}</b>;
}

function ReviewerTable({ paper, points }: { paper: Paper; points: Point[] }) {
  const reviews = reviewThreads(paper);
  const cols = formOf(paper).filter(s => reviews.some(t => t.messages[0].review_scores?.[s.key] != null));
  const order = [...cols.filter(c => c.key === "rating"), ...cols.filter(c => c.key !== "rating")];
  return (
    <div className="table-wrap"><table className="data">
      <thead><tr><th>Reviewer</th>{order.map(c => <th key={c.key} className="r" title={`Scale ${c.min}–${c.max}`}>{c.label}</th>)}
        <th className="r">Strengths</th><th className="r">Criticisms</th><th className="r">Contested</th><th className="r">No reply</th></tr></thead>
      <tbody>{reviews.map(t => {
        const mine = points.filter(x => x.thread.i === t.i), weak = mine.filter(x => !x.strength);
        return (
          <tr key={t.i}><td>{who(t)}</td>
            {order.map(c => <td key={c.key} className="r">{c.key === "rating" ? <RatingTile v={scoreNumber(t.messages[0].review_scores?.[c.key])} min={c.min} max={c.max} /> : scoreNumber(t.messages[0].review_scores?.[c.key]) ?? "–"}</td>)}
            <td className="r">{mine.length - weak.length}</td><td className="r">{weak.length}</td>
            <td className="r">{weak.filter(x => x.status === "contested").length}</td><td className="r">{weak.filter(x => x.status === "open").length}</td></tr>
        );
      })}</tbody>
    </table></div>
  );
}

const STEP = 12;
/** Points of the reviews, each with the replies of the authors and the reactions to them. */
function PointList({ points, filter, reviewers, kinds, empty, ...nav }: {
  points: Point[]; filter?: boolean; reviewers?: boolean; kinds?: boolean; empty: string;
} & Nav) {
  const [status, setStatus] = useState<Status | null>(null);
  const [rev, setRev] = useState<number | null>(null);
  const [shown, setShown] = useState(STEP);
  if (!points.length) return <p className="muted">{empty}</p>;
  const inRev = points.filter(x => rev == null || x.thread.i === rev);
  const list = inRev.filter(x => !status || x.status === status);
  const threads = [...new Map(points.map(x => [x.thread.i, x.thread])).values()].sort((a, b) => a.i - b.i);
  return (
    <>
      {filter && (
        <div className="filters">
          <div className="chips" role="group" aria-label="Status">
            <button className="chip" aria-pressed={!status} onClick={() => { setStatus(null); setShown(STEP); }}>All {inRev.length}</button>
            {STATUSES.map(s => {
              const n = inRev.filter(x => x.status === s).length;
              return <button key={s} className="chip" aria-pressed={status === s} disabled={!n && status !== s} onClick={() => { setStatus(status === s ? null : s); setShown(STEP); }}>{STATUS_NAME[s]} {n}</button>;
            })}
          </div>
          {reviewers && threads.length > 1 && (
            <select aria-label="Reviewer" value={rev ?? ""} onChange={e => { setRev(e.target.value ? Number(e.target.value) : null); setShown(STEP); }}>
              <option value="">All reviewers</option>
              {threads.map(t => <option key={t.i} value={t.i}>{who(t)}</option>)}
            </select>
          )}
        </div>
      )}
      {!list.length && <p className="muted">Nothing matches these filters.</p>}
      <ol className="points">
        {list.slice(0, shown).map(x => (
          <li key={x.node.id} className="point">
            <Txt text={x.node.text} {...nav} />
            <div className="point-facts">
              <span className="who">{who(x.thread)}</span>
              {kinds && <span>{x.strength ? "strength" : "criticism"}</span>}
              {!x.strength && <span className={`status ${x.status}`}>{STATUS_NAME[x.status]}</span>}
              <span title="Strength of the argument given by the annotator, from 0 to 1">strength {num(x.weight, 2)}</span>
              <Links id={x.node.id} {...nav} />
            </div>
            {x.replies.length > 0 && (
              <details>
                <summary>{count(x.replies.length, "reply from the authors", "replies from the authors")}</summary>
                {x.replies.map(r => (
                  <div key={r.node.id} className="reply">
                    <Line k="Authors" x={r} label={r.l === "a" ? "push back" : "agree"} {...nav} />
                    {r.reactions.map(q => <div key={q.node.id} className="reaction"><Line k={who(x.thread)} x={q} label={q.l === "a" ? "not convinced" : "accepts"} {...nav} /></div>)}
                  </div>
                ))}
              </details>
            )}
          </li>
        ))}
      </ol>
      {list.length > shown && <button className="btn more" onClick={() => setShown(n => n + STEP)}>Show {Math.min(STEP, list.length - shown)} more of {list.length - shown}</button>}
    </>
  );
}

function Line({ k, x, label, ...nav }: { k: string; x: Linked; label: string } & Nav) {
  return <><div className="point-facts"><span className="who">{k}</span><span className={x.l === "s" ? "sup" : "att"}>{label}</span><Links id={x.node.id} {...nav} /></div><Txt text={x.node.text} {...nav} /></>;
}
