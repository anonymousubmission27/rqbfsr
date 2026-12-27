import { type ReactNode, createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { fmtDate, prettySignature, ratingScale } from "../lib/forum";
import { EVAL_SEMANTICS } from "../lib/evaluation";
import { splitFields } from "../lib/markdown";
import { ASPECTS, REL, STANCE_WEIGHT, countAC, graphIndex, reviewThreads, shortScore } from "../lib/model";
import { metaThread, overallOf, type Overall, type OverallStep, type Replay, type ReplayEdge, type ReplayNode } from "../lib/replay";
import type { Role } from "../lib/roles";
import { META_THREAD } from "../lib/route";
import { SEM_GRADIENT, semColor } from "../lib/semantics";
import { outcomeWord, type Message, type Paper } from "../lib/types";
import Icon from "./Icon";
import Menu from "./Menu";
import TaggedText from "./TaggedText";

const SPEEDS = [0.5, 1, 2, 4];
const none = () => null;
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const n2 = (v: number) => v.toFixed(2);
const isAuthor = (m: Message) => m.speaker === "author";
const isMeta = (r: Replay) => r.thread.i === META_THREAD;
const nameOf = (r: Replay) => prettySignature(r.thread.name);
const sideOf = (r: Replay, m: Message) => (isMeta(r) ? "meta" : isAuthor(m) ? "auth" : "rev");
const whoOf = (m: Message) => (isAuthor(m) ? "Authors" : prettySignature(m.signature));

/** The side the reader takes: its messages are "you", and the others' are addressed to them. null: from outside. */
type Side = OverallStep["side"];
const Me = createContext<Side | null>(null);
const SIDE: Partial<Record<Role, Side>> = { reviewer: "rev", author: "auth", meta: "meta", chair: "decision" };

/** What a turn of the discussion is. */
const turnName = (o: Overall, i: number, me: Side | null) => {
  const { side } = o.steps[i], one = o.cols.length === 1, s = one ? "" : "s";
  if (side === "decision") return "Your decision";
  if (side === "meta") return me === "meta" ? "Your meta-review" : "Meta-review";
  if (side === "auth") return me === "auth" ? (one ? "Your reply" : "Your replies") : me === "rev" ? "The authors reply to you" : one ? "Reply of the authors" : "Replies of the authors";
  if (me === "rev") return i === 0 ? `Your review${s}` : `Your follow-up${s}`;
  if (me === "auth") return i === 0 ? `Review${s} of your paper` : `The reviewer${s} ${one ? "answers" : "answer"} you`;
  return i === 0 ? `Review${s}` : `Follow-up${s} of the reviewer${s}`;
};
/** The same in a word or two, under the line of time. */
const shortTurn = (o: Overall, i: number, me: Side | null) => {
  const { side } = o.steps[i];
  return side === "decision" ? "Decision" : side === "meta" ? "Meta-review" : me === side ? "You" : side === "auth" ? "Authors" : i === 0 ? `Review${o.cols.length === 1 ? "" : "s"}` : `Reviewer${o.cols.length === 1 ? "" : "s"}`;
};
const change = (v: number, was: number) => (Math.abs(v - was) < 0.005 ? "" : v > was ? " up" : " down");
const arrow = (v: number, was: number) => (Math.abs(v - was) < 0.005 ? "" : ` ${v > was ? "▲" : "▼"} ${n2(Math.abs(v - was))}`);
/** A low window, as on a small laptop: everything around the graphs gets thinner (see also site.css). */
const LOW = "(max-height: 780px) and (min-width: 961px)";
function useLow(): boolean {
  const [low, setLow] = useState(() => matchMedia(LOW).matches);
  useEffect(() => {
    const mq = matchMedia(LOW), on = () => setLow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return low;
}
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The discussion replayed: on the left the messages as they arrive, on the right the graphs that grow with them, one
 * column per reviewer and one for the meta-review, all in view. The reviewers go on in parallel, one turn at a time; the
 * criteria, the stances and the Acceptance, with the outcome it predicts, are solved again after every turn. One
 * thread can also be replayed alone. A reviewer, an author or the meta-reviewer reads it in the first person.
 */
export default function ReplayView({ paper, role, thread, hrefThread, onReveal }: {
  paper: Paper; role: Role; thread: number | null; hrefThread: (i: number | null) => string;
  /** the program chair has reached the decision */
  onReveal: () => void;
}) {
  const all = useMemo(() => { const mt = metaThread(paper), r = reviewThreads(paper); return mt ? [...r, mt] : r; }, [paper]);
  const me = SIDE[role] ?? null, sides = me === "rev" || me === "auth" ? all.filter(x => x.i !== META_THREAD) : me === "meta" ? all.filter(x => x.i === META_THREAD) : all;
  // the meta-reviewer sees the meta-review, and nothing else
  const one = me === "meta" ? sides[0] : sides.find(x => x.i === thread);
  // for the program chair the decision comes after the whole graph
  const o = useMemo(() => {
    const x = overallOf(paper, one ? [one] : all), end = x.steps[x.steps.length - 1];
    return role === "chair" && !one && end ? { ...x, steps: [...x.steps, { ...end, side: "decision" as const, cols: [] }] } : x;
  }, [paper, one, all, role]);
  if (!all.length) return <p className="load-state">This paper has no reviews to replay.</p>;
  return (
    <Me.Provider value={me}>
    <div className="replay">
      <h1 className="visually-hidden">Replay of {paper.title}</h1>
      <div className="replay-bar">
        {me !== "meta" && <div className="which" role="group" aria-label={me === "rev" ? "Which reviewer you are" : "What to replay"}>
          <a href={hrefThread(null)} aria-current={one ? undefined : "true"}>{me === "rev" || me === "auth" ? "All reviewers" : "Everyone"} <span className="n">{many(all.reduce((k, x) => k + x.messages.length, 0), "message")}</span></a>
          {sides.map(x => (
            <a key={x.i} href={hrefThread(x.i)} aria-current={x === one ? "true" : undefined}>
              {prettySignature(x.name)} <span className="n">{x.messages.length}</span>
            </a>
          ))}
        </div>}
        {me && <p className="replay-me">You are <b>{me === "auth" ? "the authors" : me === "meta" ? "the meta-reviewer" : me === "decision" ? "the program chair" : one ? prettySignature(one.name) : "every reviewer"}</b></p>}
      </div>
      <Player key={`${role}|${one?.i}`} paper={paper} o={o} onReveal={onReveal} />
    </div>
    </Me.Provider>
  );
}

function Player({ paper, o, onReveal }: { paper: Paper; o: Overall; onReveal: () => void }) {
  const me = useContext(Me);
  const last = o.steps.length - 1;
  // the program chair starts from the whole graph; the turns can still be played from the beginning
  const decides = o.steps[last].side === "decision";
  const [at, setAt] = useState(me === "decision" ? (decides ? last - 1 : last) : 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const feed = useRef<HTMLDivElement>(null);
  const alone = o.cols.length === 1;
  /** Argument -> its thread and its turn in the whole discussion. */
  const where = useMemo(() => {
    const k = new Map<string, { r: Replay; n: ReplayNode; step: number; key: string }>();
    o.cols.forEach((r, col) => r.nodes.forEach(n => k.set(n.id, { r, n, step: isMeta(r) ? o.steps.findIndex(s => s.side === "meta") : n.step, key: `${col}:${n.step}` })));
    return k;
  }, [o]);

  const jump = useCallback((i: number) => { setPlaying(false); setFocus(null); setAt(Math.max(0, Math.min(last, i))); }, [last]);
  const toggle = useCallback(() => {
    if (!last) return;
    if (at === last && !playing) setAt(0);
    setFocus(null);
    setPlaying(p => !p);
  }, [at, last, playing]);

  // each turn stays long enough for its arguments to come in; longer turns stay a little longer
  useEffect(() => {
    if (!playing) return;
    if (at >= last) { setPlaying(false); return; }
    const ms = o.steps[at + 1].side === "decision" ? 1500 : Math.min(9000, 3200 + 45 * o.steps[at].cols.reduce((k, c) => k + o.cols[c].nodes.filter(n => n.step === o.steps[at].at[c]).length, 0)) / speed;
    const timer = setTimeout(() => setAt(i => i + 1), ms);
    return () => clearTimeout(timer);
  }, [playing, at, last, speed, o]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.matches?.("input, select, textarea")) return;
      if (e.key === " " && !el.closest?.("button, a, summary")) { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); jump(at + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); jump(at - 1); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [toggle, jump, at]);

  // the turn that has just arrived is brought to the top of the feed (only the feed scrolls)
  useLayoutEffect(() => {
    const box = feed.current, el = box?.querySelector<HTMLElement>(`[data-step="${at}"]`);
    if (box && el) box.scrollTo({ top: el.offsetTop, behavior: reduced() ? "auto" : "smooth" });
  }, [at]);

  useEffect(() => { if (o.steps[at].side === "decision") onReveal(); }, [o, at]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = useCallback((nid: string) => {
    const n = where.get(nid);
    if (!n) return;
    setPlaying(false);
    setFocus(nid);
    setOpen(o => new Set(o).add(n.key));
    requestAnimationFrame(() => {
      const box = feed.current, el = box?.querySelector<HTMLElement>(`[data-nid="${CSS.escape(nid)}"]`);
      if (box && el) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 90, behavior: "smooth" });
    });
  }, [where]);
  const overText = (e: MouseEvent) => setFocus((e.target as HTMLElement).closest<HTMLElement>("[data-nid]")?.dataset.nid ?? null);

  const g = graphIndex(paper);
  const flip = (key: string) => setOpen(o => { const s = new Set(o); if (s.has(key)) s.delete(key); else s.add(key); return s; });
  const scale = ratingScale(paper.year);
  const ratings = o.cols.filter(r => r.thread.rating[1] != null).map(r => r.thread.rating[1]!);
  return (
    <>
      <div className="replay-body">
        <div className="feed" ref={feed} onMouseOver={overText} onMouseLeave={() => setFocus(null)} role="group" aria-label="Messages so far">
          {o.steps.slice(0, at + 1).map((s, i) => (
            <section key={i} data-step={i} className={i === at ? "turn now" : "turn"}>
              <h2>{i + 1}. {turnName(o, i, me)}</h2>
              {s.cols.map(c => {
                const r = o.cols[c], turn = r.steps[s.at[c]], key = `${c}:${s.at[c]}`, full = open.has(key) || (i === at && s.cols.length === 1);
                return (
                  <TurnCard key={key} r={r} k={s.at[c]} many={!alone} mode={full ? "full" : i === at ? "start" : "closed"} onFlip={i === at && s.cols.length === 1 ? undefined : () => flip(key)}>
                    {turn.ms.map(m => (
                      <div key={m.tid} className="hl">
                        {turn.ms.length > 1 && <p className="msg-date">{fmtDate(m.date)}</p>}
                        {splitFields(m.text).map((f, j) => (
                          <div key={j} className="msg-field">
                            {f.label && <strong className="field-name">{f.label}</strong>}
                            <TaggedText text={f.text} tid={m.tid} g={g} score={none} aspect={none} onOpen={show} openTo="show it in the graph" />
                          </div>
                        ))}
                      </div>
                    ))}
                  </TurnCard>
                );
              })}
              {s.side === "decision" && <DecisionCard paper={paper} predicted={s.acceptance >= 0.5 ? "Accept" : "Reject"} />}
            </section>
          ))}
        </div>
        <section className="stage" aria-label="Argument graph so far">
          <Head o={o} at={at}>
            {decides ? (at === last ? (
              <div className={`outcome-node decided ${paper.decision}`}><b>{outcomeWord(paper.decision === "Accept")}</b><span>your decision{RANK(paper)}</span></div>
            ) : at === last - 1 && <button className="btn" onClick={() => jump(last)}>Show your decision</button>)
              : at === last && !alone && <>Decision of the venue: <b>{paper.decision}</b></>}
          </Head>
          <Stage o={o} at={at} focus={focus} onFocus={setFocus} onPick={show} />
          <Caption o={o} at={at} focus={focus ? where.get(focus) : undefined} />
        </section>
      </div>
      <div className={last ? "transport" : "transport still"}>
        {last > 0 && <div className="transport-btns">
          <button className="play" onClick={toggle} disabled={!last} aria-label={playing ? "Pause" : at === last && last ? "Play again" : "Play"}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">{playing ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M8 5l11 7-11 7z" />}</svg>
          </button>
          <button className="icon-btn" onClick={() => jump(at - 1)} disabled={!at} aria-label="Previous turn" title="Previous turn  ( ← )"><Icon name="back" /></button>
          <button className="icon-btn" onClick={() => jump(at + 1)} disabled={at === last} aria-label="Next turn" title="Next turn  ( → )"><Icon name="back" className="flip" /></button>
          <select aria-label="Speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>{SPEEDS.map(s => <option key={s} value={s}>{s}×</option>)}</select>
        </div>}
        {last > 0 && <Timeline o={o} at={at} onJump={jump} />}
        <div className="verdict">
          <div className="turn-n">{last > 0 ? `Turn ${at + 1} of ${last + 1}` : "How the values are computed"}
            <Menu title="How the values are computed" label={<span aria-label="How the values are computed">i</span>}>
              <p className="replay-note">
              The values are computed from the annotated graph after each turn ({EVAL_SEMANTICS} semantics): nobody declared them, and they can disagree with the ratings.
              Each criterion starts at 0.5; a stance weighs soundness and contribution 0.4 each, presentation 0.2.
              {!alone && " The reviewers go on in parallel, whatever the dates of their messages. Acceptance is the mean of their stances; the meta-review, when it arrives, counts for half. From 0.5 up, the predicted outcome is Accept."}
              </p>
            </Menu>
          </div>
          {ratings.length > 0 && <span title="On OpenReview, at the end of the discussion">{me === "rev" ? "Your r" : "R"}ating{ratings.length === 1 ? "" : "s"} in the end: <b>{ratings.join(", ")}</b> on {scale.min}–{scale.max}</span>}
        </div>
      </div>
      <p className="visually-hidden" role="status">{!playing && `Turn ${at + 1}: ${turnName(o, at, me)}. ${alone ? "Stance" : "Acceptance"} ${n2(o.steps[at].acceptance)}.`}</p>
    </>
  );
}

// ---------- the graphs

/** The turn of one thread in the feed: closed, its first lines, or in full. */
function TurnCard({ r, k, many: several, mode, onFlip, children }: { r: Replay; k: number; many: boolean; mode: "closed" | "start" | "full"; onFlip?: () => void; children: ReactNode }) {
  const me = useContext(Me), { ms } = r.steps[k], m = ms[0], end = ms[ms.length - 1], side = sideOf(r, m), mine = me === side;
  const args = ms.reduce((n, x) => n + countAC(x.text), 0), name = nameOf(r);
  /** the points of the other side made so far, and those this turn takes up */
  const before = new Set(r.nodes.filter(n => n.step < k && n.kind !== side).map(n => n.id));
  const taken = new Set(r.edges.filter(e => e.step === k && before.has(e.t)).map(e => e.t)).size;
  const to = side === "auth" ? (me === "rev" ? (several ? `to you, ${name}` : "to you") : `to ${name}`) : mine ? (several && side === "rev" ? `as ${name}` : "") : me === "auth" && k > 0 ? "to you" : "";
  return (
    <article className={`msg ${side}${me ? (mine ? " mine" : " theirs") : ""}`}>
      <button className="msg-head" aria-expanded={mode === "full"} disabled={!onFlip} onClick={onFlip}>
        <b>{mine ? "You" : whoOf(m)}</b>{to && <span>{to}</span>}
        <span>{ms.length > 1 ? `${ms.length} messages, ${fmtDate(m.date, false)}${fmtDate(end.date, false) === fmtDate(m.date, false) ? "" : ` – ${fmtDate(end.date, false)}`}` : fmtDate(m.date)}</span>
        <span className="msg-n">{many(args, "argument")}</span>
        {taken > 0 && <span className="msg-to">{side === "auth" ? "replies to" : "comes back on"} {taken} of {me && !mine ? "your" : me && mine ? "their" : "the"} {many(before.size, "point")}</span>}
      </button>
      {mode !== "closed" && <div className={mode === "start" ? "msg-start" : undefined} onClick={mode === "start" ? onFlip : undefined}>{children}</div>}
    </article>
  );
}

/** ", oral" and the like, when the venue says how the paper was accepted. */
const RANK = (p: Paper) => { const x = p.decision_note?.decision?.match(/\((.+)\)/)?.[1]; return x ? `, ${x.toLowerCase()}` : ""; };

/** The last step of the program chair: the decision, next to what the graphs predict. */
function DecisionCard({ paper, predicted }: { paper: Paper; predicted: string }) {
  const d = paper.decision_note;
  return (
    <article className="msg mine decision">
      <div className="msg-head"><b>You</b>{d?.date && <span>{fmtDate(d.date)}</span>}</div>
      <div className="hl">
        <p><span className={`outcome ${paper.decision}`}>{outcomeWord(paper.decision === "Accept")}{RANK(paper)}</span></p>
        <p>Predicted from the graphs: {outcomeWord(predicted === "Accept")}, {predicted === paper.decision ? "the same outcome" : "the opposite outcome"}.</p>
        {d?.text?.trim() && <p>{d.text}</p>}
      </div>
    </article>
  );
}

/** The node on top of the graphs: the outcome predicted by the Acceptance (or by the stance of a thread alone) so far. */
function Head({ o, at, children }: { o: Overall; at: number; children?: ReactNode }) {
  const me = useContext(Me), s = o.steps[at], was = o.steps[Math.max(0, at - 1)].acceptance, alone = o.cols.length === 1;
  const yes = s.acceptance >= 0.5, colour = semColor(yes ? 1 : 0), known = s.reviewers != null || s.meta != null;
  return (
    <div className="acc-head">
      <p>{!alone && (s.meta != null && s.reviewers != null ? <>½ × <b>{n2(s.reviewers)}</b> reviewers + ½ × <b>{n2(s.meta)}</b> meta-review</> : s.reviewers != null ? "Mean of the reviewers so far" : s.meta != null ? "The meta-review alone" : "No annotated argument yet")}</p>
      <div className="outcome-node" style={known ? { background: colour.bg, color: colour.ink } : undefined} title="Predicted from the graphs so far: Accept from 0.5 up">
        <b key={String(yes)}>{known ? outcomeWord(yes) : "–"}</b>
        <span>{known ? <>{!alone ? "acceptance" : me === "rev" || (me === "meta" && isMeta(o.cols[0])) ? "your stance" : `stance of ${isMeta(o.cols[0]) ? "the meta-review" : nameOf(o.cols[0])}`} {n2(s.acceptance)}{arrow(s.acceptance, was)}</> : "no value yet"}</span>
        {known && <div className="acc-bar"><i style={{ width: `${100 * s.acceptance}%` }} /></div>}
      </div>
      <div className="acc-end">{children}</div>
    </div>
  );
}

/** LINK: room for the lines from the graphs to the node on top. */
const LINK = 26, TANK = { y: 92, h: 36 }, HEAD_H = LINK + TANK.y + TANK.h + 2, GAP = 10, FRAME = 26, PAD = 7;
/** One thread alone: height of the lines to the three criteria, and of their boxes. */
const ALONE = { link: 64, box: 54 };
/** The smallest cell of a dot, and the smallest room for the lines between two bands. */
const CELL = { all: 9.5, alone: 22 }, BAND_GAP = 24;
interface Row { col: number; step: number; y: number; h: number }
/** crit: the middle of the three criteria of every column; side: room for the names of the turns (one thread alone) */
interface Layout { crit: number[][]; tw: number; side: number; w: number; h: number; cw: number; x: number[]; pos: Map<string, [number, number]>; rows: Row[]; r: number }

/**
 * A sketch of the graphs: one column per thread, one band of dots per turn, with room for the lines between the bands.
 * The bands of the same turn are level in every column. Everything is placed from the start, so nothing moves when a turn
 * arrives. It fits the height as long as the dots stay readable (CELL); beyond that it is taller, and scrolls.
 */
function layoutOf(o: Overall, width: number, h: number): Layout {
  const n = o.cols.length, metaApart = n > 1 && isMeta(o.cols[n - 1]) ? FRAME - GAP : 0;
  const alone = n === 1, w = alone ? width : Math.max(width, n * 132 + (n + 1) * GAP + metaApart);
  // one thread alone stays compact, in the middle under its outcome
  const cw = alone ? Math.min(960, w - 2 * GAP) : (w - (n + 1) * GAP - metaApart) / n;
  const x = o.cols.map((_, k) => (alone ? (w - cw) / 2 : GAP + k * (cw + GAP) + (k === n - 1 ? metaApart : 0)));
  const side = alone && cw > 620 ? 124 : 20;
  const tw = alone ? Math.min(190, (cw - 24) / 3) : Math.min(150, (cw - 2 * PAD - 12) / 3), apart = alone ? Math.min(250, (cw - tw) / 2) : (cw - 2 * PAD - tw) / 2;
  const crit = x.map(x0 => ASPECTS.map((_, j) => x0 + cw / 2 + (j - 1) * apart));
  const bands = o.cols.map(r => r.steps.map((_, step) => r.nodes.filter(q => q.step === step)));
  const turns = Math.max(...bands.map(b => b.length));
  const top = alone ? 62 : 44, room = h - top - (alone ? 20 : 12), wide = alone ? cw - 2 * side : cw - 34;
  let c = alone ? 46 : 24; // the cell of a dot, the same in every column
  const per = () => Math.max(1, Math.floor(wide / c));
  /** lines of dots of every turn: those of the longest band (alone, a turn without arguments keeps a thin row) */
  const lines = () => Array.from({ length: turns }, (_, t) => Math.max(alone ? 0.5 : 0, ...bands.map(b => Math.ceil((b[t]?.length ?? 0) / per()))));
  const total = (l: number[]) => l.reduce((a, b) => a + b, 0) * c;
  const gaps = Math.max(1, lines().filter(l => l).length - 1);
  const least = alone ? CELL.alone : CELL.all;
  while (c > least && total(lines()) + gaps * Math.max(BAND_GAP, c * 1.3) > room) c = Math.max(least, c - 0.5);
  const l = lines(), gap = Math.max(BAND_GAP, Math.min(alone ? 150 : 76, (room - total(l)) / gaps)), p = per(), ys: number[] = [];
  l.reduce((y, k) => { ys.push(y); return y + (k ? k * c + gap : 0); }, top);
  const pos: Layout["pos"] = new Map(), rows: Row[] = [];
  bands.forEach((b, col) => b.forEach((list, step) => {
    const each = Math.ceil(list.length / Math.ceil(list.length / p)); // lines of the same length: none with a single dot left
    list.forEach((q, i) => {
      const line = Math.floor(i / each), k = Math.min(each, list.length - line * each);
      pos.set(q.id, [x[col] + (alone ? side : 20) + wide / 2 + ((i % each) - (k - 1) / 2) * Math.min(wide / k, c * (alone ? 1.3 : 1.7)), ys[step] + (line + 0.5) * c]);
    });
    if (l[step]) rows.push({ col, step, y: ys[step], h: Math.max(0.5, Math.ceil(list.length / p)) * c });
  }));
  const need = Math.ceil(top + total(l) + gap * (l.filter(k => k).length - 1) + (alone ? 20 : 12));
  return { crit, tw, side, w, h: Math.max(h, need), cw, x, pos, rows, r: c * 0.38 };
}

/** names of the criteria where there is little room */
const SHORT: Record<string, string> = { Soundness: "Sound.", Presentation: "Pres.", Contribution: "Contr." };

function Stage({ o, at, focus, onFocus, onPick }: { o: Overall; at: number; focus: string | null; onFocus: (id: string | null) => void; onPick: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setSize([el.clientWidth, el.clientHeight]);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  const [w, h] = size;
  const alone = o.cols.length === 1, headH = alone ? ALONE.link + ALONE.box + 2 : HEAD_H;
  const L = useMemo(() => (w && h ? layoutOf(o, w, h - headH) : null), [o, w, h, headH]);
  const me = useContext(Me), s = o.steps[at];

  // where the graphs do not fit, the turn that has just arrived is brought into view, under the criteria that stay on top
  useEffect(() => {
    const el = box.current;
    if (!el || !L || !s.cols.length) return;
    const now = L.rows.filter(r => s.cols.includes(r.col) && s.at[r.col] === r.step);
    const from = Math.min(...now.map(r => r.y)), to = Math.max(...now.map(r => r.y + r.h)), view = el.clientHeight - headH;
    el.scrollTo({ left: L.x[s.cols[0]] + L.cw / 2 - el.clientWidth / 2, top: now.length ? Math.min(from - 24, (from + to - view) / 2) : 0, behavior: reduced() ? "auto" : "smooth" });
  }, [L, s, headH]);
  // the argument pointed at in the text, too
  useEffect(() => {
    const el = box.current, p = focus && L?.pos.get(focus);
    if (!el || !p) return;
    const view = el.clientHeight - headH;
    if (p[1] < el.scrollTop + 8 || p[1] > el.scrollTop + view - 8) el.scrollTo({ top: p[1] - view / 2, behavior: reduced() ? "auto" : "smooth" });
  }, [focus, L, headH]);

  const near = useMemo(() => {
    if (!focus) return null;
    const k = new Set([focus]);
    o.cols.forEach((r, c) => r.edges.forEach(e => { if (e.step <= s.at[c] && (e.s === focus || e.t === focus)) { k.add(e.s); k.add(e.t); } }));
    return k;
  }, [o, s, focus]);
  const focusCol = focus ? o.cols.findIndex(r => r.nodes.some(n => n.id === focus)) : -1;
  const metaAt = alone ? -1 : o.cols.findIndex(isMeta);
  const revs = metaAt < 0 ? o.cols.length : metaAt;
  return (
    <div className="stage-box" ref={box}>
      {L && <>
        {alone ? <Criteria r={o.cols[0]} k={s.at[0]} L={L} near={near} /> : <svg className="stage-top" width={L.w} height={HEAD_H} role="img"
          aria-label={o.cols.map((r, c) => `${nameOf(r)}: ${s.at[c] < 0 ? "nothing yet" : `stance ${n2(r.steps[s.at[c]].stance)}`}`).join("; ")}>
          <g className="links">
            {[revs > 0 ? (L.x[0] + L.x[revs - 1] + L.cw) / 2 : null, metaAt >= 0 ? L.x[metaAt] + L.cw / 2 : null].map((x, j) => x != null && (
              <path key={j} className={j && s.at[metaAt] < 0 ? "later" : undefined} d={`M${L.w / 2} 0C${L.w / 2} ${LINK * 0.7} ${x} ${LINK * 0.3} ${x} ${LINK + 2}`} />
            ))}
          </g>
          <g transform={`translate(0 ${LINK})`}>
          {revs > 0 && <Group x={L.x[0]} w={L.x[revs - 1] + L.cw - L.x[0]} label="Graph of the reviewers" />}
          {metaAt >= 0 && <Group x={L.x[metaAt]} w={L.cw} label={L.cw < 150 ? "Meta-review" : "Graph of the meta-review"} />}
          {o.cols.map((r, c) => {
            const k = s.at[c], now = k < 0 || !r.counted ? null : r.steps[k], was = now && s.cols.includes(c) && k > 0 ? r.steps[k - 1] : now;
            const { tw } = L, stance = now?.stance ?? 0;
            return (
              <g key={r.thread.i} transform={`translate(${L.x[c]} 0)`} className={`col${k < 0 ? " later" : ""}${s.cols.includes(c) ? " cur" : ""}`}>
                <rect className="col-bg" x={0.5} y={24} width={L.cw - 1} height={HEAD_H} rx={6} />
                <text className="st-name" x={PAD} y={40}>{L.cw < 175 ? nameOf(r).replace(/^Reviewer /, "") : nameOf(r)}</text>
                {now && <text className={`st-val${change(now.stance, was!.stance)}`} x={L.cw - PAD} y={40} textAnchor="end">{n2(now.stance)}</text>}
                {k >= 0 && !r.counted && <text x={L.cw - PAD} y={40} textAnchor="end"><title>The review has no annotated argument: it does not count in the mean</title>not counted</text>}
                <rect className="tank-bg" x={PAD} y={46} width={L.cw - 2 * PAD} height={8} rx={2} />
                <rect className="level" x={PAD} y={46} width={L.cw - 2 * PAD} height={8} rx={2} style={{ transform: `scaleX(${stance})`, transformOrigin: `${PAD}px 0`, fill: semColor(stance).bg }} />
                <line className="half" x1={L.cw / 2} x2={L.cw / 2} y1={44} y2={56} />
                {ASPECTS.map((a, j) => {
                  const v = now?.criteria[a] ?? 0.5;
                  return (
                    <g key={a} transform={`translate(${L.crit[c][j] - L.x[c] - tw / 2} ${TANK.y})`} className={near && c === focusCol && !near.has(a) ? "faint" : undefined}>
                      <text x={0} y={-19}>{tw < 82 ? SHORT[a] : a}</text>
                      <text className={`st-val small${now ? change(v, was!.criteria[a]) : ""}`} x={0} y={-5}>{now ? n2(v) : "–"}</text>
                      <rect className="tank-bg" width={tw} height={TANK.h} rx={2} />
                      {now && <rect className="level" width={tw} height={TANK.h} rx={2} style={{ transform: `scaleY(${v})`, transformOrigin: `0 ${TANK.h}px`, fill: semColor(v).bg }} />}
                      <line className="half" x1={0} x2={tw} y1={TANK.h / 2} y2={TANK.h / 2} />
                    </g>
                  );
                })}
              </g>
            );
          })}
          </g>
        </svg>}
        <svg width={L.w} height={L.h} className={alone ? "alone" : undefined} role="group" aria-label="Arguments and relations so far">
          {o.cols.map((r, c) => {
            const k = s.at[c];
            const target = (t: string): [number, number] | undefined => {
              const j = (ASPECTS as readonly string[]).indexOf(t);
              return j < 0 ? L.pos.get(t) : [L.crit[c][j], 0];
            };
            const strength = k < 0 ? {} : r.steps[k].strength, fresh = (step: number) => s.cols.includes(c) && step === k;
            const wire = (e: ReplayEdge) => {
              const a = L.pos.get(e.s), b = target(e.t);
              if (!a || !b) return null;
              const my = (a[1] + b[1]) / 2, on = near ? e.s === focus || e.t === focus : fresh(e.step);
              return <path key={`${e.s}>${e.t}`} pathLength={1} d={`M${a[0]} ${a[1]}C${a[0]} ${my} ${b[0]} ${my} ${b[0]} ${b[1]}`} className={`wire ${e.l}${on ? " on" : near ? " faint" : ""}${!near && fresh(e.step) ? " new" : ""}`} />;
            };
            return (
              <g key={r.thread.i} className={`col${k < 0 ? " later" : ""}${s.cols.includes(c) ? " cur" : ""}`}>
                {!alone && <rect className="col-bg" x={L.x[c] + 0.5} y={-10} width={L.cw - 1} height={L.h + 9} rx={6} />}
                <g fill="none">{r.edges.filter(e => e.step <= k).map(wire)}</g>
                {L.rows.filter(x => x.col === c).map(x => (
                  <rect key={x.step} className={`band ${sideOf(r, r.steps[x.step].ms[0])}${x.step > k ? " later" : ""}`} x={L.x[c] + PAD} y={x.y} width={4} height={x.h} rx={2}>
                    <title>{`${isMeta(r) ? "Meta-review" : x.step === 0 ? "Review" : isAuthor(r.steps[x.step].ms[0]) ? "Authors" : "Reviewer"}: ${many(r.nodes.filter(n => n.step === x.step).length, "argument")}`}</title>
                  </rect>
                ))}
                {L.side > 100 && L.rows.map(x => (
                  <text key={x.step} className={`turn-name${x.step > k ? " later" : ""}`} x={L.x[c] + PAD + 12} y={x.y + x.h / 2} dominantBaseline="central">
                    {isMeta(r) ? (me === "meta" ? "You" : "Meta-review") : isAuthor(r.steps[x.step].ms[0]) ? (me === "auth" ? "You" : "Authors") : me === "rev" ? "You" : x.step ? "Reviewer" : "Review"}
                  </text>
                ))}
                {alone && L.rows.filter(x => !r.nodes.some(n => n.step === x.step)).map(x => (
                  <text key={x.step} className={`no-args${x.step > k ? " later" : ""}`} x={L.w / 2} y={x.y + x.h / 2} textAnchor="middle" dominantBaseline="central">no arguments</text>
                ))}
                {r.nodes.filter(n => n.step > k).map(n => <circle key={n.id} className="ghost" cx={L.pos.get(n.id)![0]} cy={L.pos.get(n.id)![1]} r={L.r} />)}
                {r.nodes.filter(n => n.step <= k).map((n, i, all) => {
                  const [x, y] = L.pos.get(n.id)!, v = strength[n.id] ?? 0, now = fresh(n.step);
                  return (
                    <g key={n.id} className={`node ${n.kind}${near && !near.has(n.id) ? " faint" : ""}${focus === n.id ? " sel" : ""}`} transform={`translate(${x} ${y})`}
                      onMouseEnter={() => onFocus(n.id)} onMouseLeave={() => onFocus(null)} onClick={() => onPick(n.id)}>
                      <g className={now ? "pop" : undefined} style={now ? { animationDelay: `${Math.min(900, 45 * (i - all.findIndex(q => q.step === n.step)))}ms` } : undefined}>
                        <circle className="hit" r={L.r * 1.35} />
                        <circle className="dot" r={L.r} style={{ fill: semColor(v).bg }} />
                        {L.r >= 13 && <text className="w" textAnchor="middle" dominantBaseline="central" style={{ fill: semColor(v).ink, fontSize: Math.min(13, L.r * 0.8) }}>{shortScore(v)}</text>}
                      </g>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </>}
    </div>
  );
}

/** The three criteria of one thread replayed alone, each tied to the outcome above with its weight in the stance. */
function Criteria({ r, k, L, near }: { r: Replay; k: number; L: Layout; near: ReadonlySet<string> | null }) {
  const now = r.counted ? r.steps[k] : null, was = r.steps[Math.max(0, k - 1)], { link, box } = ALONE;
  return (
    <svg className="stage-top" width={L.w} height={link + box + 2} role="img" aria-label={ASPECTS.map(a => `${a} ${now ? n2(now.criteria[a]) : "without a value"}`).join("; ")}>
      <g className="links">{L.crit[0].map((x, j) => <path key={j} d={`M${L.w / 2} 0C${L.w / 2} ${link * 0.45} ${x} ${link * 0.05} ${x} ${link * 0.5}V${link}`} />)}</g>
      {ASPECTS.map((a, j) => {
        const v = now?.criteria[a], x = L.crit[0][j], w = L.tw;
        return (
          <g key={a} transform={`translate(${x - w / 2} ${link})`} className={`crit${near && !near.has(a) ? " faint" : ""}`}>
            <text className="times" x={w / 2} y={-14} textAnchor="middle">× {STANCE_WEIGHT[a]}</text>
            <rect className="crit-box" x={0.75} y={0.75} width={w - 1.5} height={box - 1.5} rx={5} />
            <text className="st-name" x={12} y={23}>{w < 150 ? SHORT[a] : a}</text>
            <text className={`st-val${v != null ? change(v, was.criteria[a]) : ""}`} x={w - 12} y={23} textAnchor="end">{v == null ? "–" : n2(v)}</text>
            <rect className="tank-bg" x={12} y={34} width={w - 24} height={9} rx={2} />
            {v != null && <rect className="level" x={12} y={34} width={w - 24} height={9} rx={2} style={{ transform: `scaleX(${v})`, transformOrigin: "12px 0", fill: semColor(v).bg }} />}
            <line className="half" x1={w / 2} x2={w / 2} y1={31} y2={46} />
          </g>
        );
      })}
    </svg>
  );
}

const Group = ({ x, w, label }: { x: number; w: number; label: string }) => (
  <g className="group">
    <text x={x + w / 2} y={13} textAnchor="middle">{label}</text>
    <path d={`M${x + 0.5} 23v-4h${w - 1}v4`} />
  </g>
);

/** The argument under the pointer, or what the last turn changed. */
function Caption({ o, at, focus }: { o: Overall; at: number; focus?: { r: Replay; n: ReplayNode; step: number } }) {
  const me = useContext(Me), s = o.steps[at];
  if (focus && focus.step <= at) {
    const { r, n } = focus, k = s.at[o.cols.indexOf(r)];
    const isAspect = (id: string) => (ASPECTS as readonly string[]).includes(id), node = (id: string) => r.nodes.find(x => x.id === id);
    const out = r.edges.filter(e => e.s === n.id && e.step <= k), hit = out.map(e => node(e.t)).find(x => x && x.kind !== n.kind);
    const whose = (x: ReplayNode) => (x.kind === me ? "your point" : x.kind === "auth" ? "the authors' point" : "the reviewer's point");
    return (
      <div className="stage-cap">
        <b>{n.name}</b> · {n.kind === me ? "you" : n.kind === "auth" ? `authors to ${me === "rev" ? "you" : nameOf(r)}` : nameOf(r)} · strength {n2(r.steps[k].strength[n.id] ?? 0)}
        {out.slice(0, 4).map(e => <span key={e.t}> · <span className={e.l === "s" ? "sup" : "att"}>{REL[e.l][0]}</span> {isAspect(e.t) ? e.t.toLowerCase() : node(e.t)?.name ?? e.t}</span>)}
        <p>{n.text}</p>
        {hit && <p className="muted">On {whose(hit)} {hit.name}: “{hit.text}”</p>}
      </div>
    );
  }
  if (!s.cols.length) {
    return (
      <div className="stage-cap">
        <b>The whole graph</b>: {many(o.cols.reduce((k, r) => k + r.nodes.length, 0), "argument")}.
        <p>{s.reviewers != null && <>Reviewers <b>{n2(s.reviewers)}</b> · </>}{s.meta != null && <>meta-review <b>{n2(s.meta)}</b> · </>}acceptance <b>{n2(s.acceptance)}</b></p>
      </div>
    );
  }
  const all = s.cols.map(c => ({ r: o.cols[c], now: o.cols[c].steps[s.at[c]], was: s.at[c] > 0 ? o.cols[c].steps[s.at[c] - 1] : null, k: s.at[c] }));
  const args = all.reduce((k, x) => k + x.r.nodes.filter(n => n.step === x.k).length, 0);
  const rel = all.flatMap(x => x.r.edges.filter(e => e.step === x.k));
  const { r, now, was } = all[0], who = isMeta(r) ? "the meta-review" : nameOf(r), stance = me === (isMeta(r) ? "meta" : "rev") ? "Your stance" : `The stance of ${who}`;
  const moved = was ? ASPECTS.map(a => [a, now.criteria[a] - was.criteria[a]] as const).filter(x => Math.abs(x[1]) >= 0.005) : [];
  return (
    <div className="stage-cap">
      <b>{turnName(o, at, me)}</b>: {many(args, "argument")}, {many(rel.filter(e => e.l === "s").length, "support")} and {many(rel.filter(e => e.l === "a").length, "attack")}.
      {all.length > 1 ? (
        <p className="stances-now">Stances: {all.map((x, j) => (
          <span key={x.r.thread.i}>{j > 0 && " · "}{nameOf(x.r).replace(/^Reviewer /, "")} {!x.r.counted ? "not counted" : <>{x.was && Math.abs(x.was.stance - x.now.stance) >= 0.005 && `${n2(x.was.stance)} → `}<b>{n2(x.now.stance)}</b></>}</span>
        ))}</p>
      ) : (
        <p>{!r.counted ? `The review itself has no annotated argument, so ${who} has no stance.` : !was ? `${stance} ${r.steps.length > 1 ? "starts at" : "is"} ${n2(now.stance)}.`
          : !moved.length ? "No criterion moves."
          : moved.map(([a, d]) => `${a} ${d > 0 ? "rises" : "falls"} by ${n2(Math.abs(d))}`).join(", ") + `. ${stance} goes from ${n2(was.stance)} to ${n2(now.stance)}.`}</p>
      )}
      <p className="cap-key">
        <span>dots: arguments, strength 0 <i className="grad" style={{ background: SEM_GRADIENT }} /> 1</span>
        <span>bars: <i className="k rev" />reviewer <i className="k auth" />authors <i className="k meta" />meta-review</span>
        <span>lines: <span className="sup">support</span>, <span className="att">attack</span></span>
      </p>
    </div>
  );
}

/** The Acceptance (or the stance) after every turn: a line that draws itself, and the handle to move through the discussion. */
function Timeline({ o, at, onJump }: { o: Overall; at: number; onJump: (i: number) => void }) {
  const me = useContext(Me);
  const n = o.steps.length, H = useLow() ? 40 : 58, what = o.cols.length > 1 ? "Acceptance" : "Stance";
  const x = (i: number) => (n > 1 ? 2 + 96 * i / (n - 1) : 50), y = (v: number) => 8 + (H - 16) * (1 - v);
  const seen = o.steps.slice(0, at + 1).map((s, i) => `${x(i)},${y(s.acceptance)}`).join(" "), clip = useId();
  return (
    <div className={`timeline${n > 9 ? " crowded" : ""}`} style={{ height: H + 16 }} role="group" aria-label={`${what} after each turn`}>
      <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true" style={{ height: H }}>
        {/* green over the threshold, red under it: on which side the outcome is, and by how much */}
        {([["s", 0], ["a", y(0.5)]] as const).map(([k, top]) => (
          <g key={k}>
            <clipPath id={`${clip}${k}`}><rect x={0} y={top} width={100} height={H / 2} /></clipPath>
            <polygon className={`area ${k}`} clipPath={`url(#${clip}${k})`} points={`${x(0)},${y(0.5)} ${seen} ${x(at)},${y(0.5)}`} />
          </g>
        ))}
        <line className="half" x1={0} x2={100} y1={y(0.5)} y2={y(0.5)} />
        <polyline points={seen} />
      </svg>
      {o.steps.map((s, i) => (
        <button key={i} className={`tick ${s.side}${i > at ? " later" : ""}`} aria-current={i === at ? "step" : undefined}
          style={{ left: `${x(i)}%`, top: i > at ? y(0.5) : y(s.acceptance) }} onClick={() => onJump(i)}
          aria-label={`Turn ${i + 1}: ${turnName(o, i, me)}`} title={`${i + 1}. ${turnName(o, i, me)}${i <= at ? ` · ${what} ${n2(s.acceptance)}` : ""}`} />
      ))}
      {o.steps.map((_, i) => <span key={i} className={`tick-name${i === at ? " now" : i > at ? " later" : ""}`} style={{ left: `${x(i)}%` }} aria-hidden="true">{shortTurn(o, i, me)}</span>)}
    </div>
  );
}
