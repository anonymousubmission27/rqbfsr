import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LoadState, useLoad } from "../App";
import { fold, loadIndex, matchRank, mean, terms, type PaperEntry } from "../lib/data";
import { openReviewUrl, ratingScale } from "../lib/forum";
import { hrefOf, type Year } from "../lib/route";
import { semColor } from "../lib/semantics";
import Icon from "./Icon";

type Sort = "match" | "title" | "high" | "low" | "split";
const SORTS: [Sort, string][] = [
  ["match", "Relevance"], ["title", "Title"], ["high", "Highest mean rating"], ["low", "Lowest mean rating"], ["split", "Reviewers most divided"],
];
interface Filters { q: string; area: string; outcome: boolean; decision: "" | "Accept" | "Reject"; sort: Sort; shown: number; scroll: number }
const PAGE = 40;
const NONE: Filters = { q: "", area: "", outcome: false, decision: "", sort: "match", shown: PAGE, scroll: 0 };
/** The search of each edition is kept while the site is open: back from a paper, the list is as it was left. */
const kept = new Map<Year, Filters>();

const spread = (p: PaperEntry) => {
  const r = p.ratings.filter((x): x is number => x != null);
  return r.length ? Math.max(...r) - Math.min(...r) : -1;
};

export default function PaperPicker({ year }: { year: Year }) {
  const index = useLoad(year, () => loadIndex(year));
  const [f, setF] = useState<Filters>(() => kept.get(year) ?? NONE);
  const set = (x: Partial<Filters>) => setF(o => ({ ...o, shown: PAGE, ...x }));
  const box = useRef<HTMLElement>(null), input = useRef<HTMLInputElement>(null);
  const latest = useRef(f);
  latest.current = f;
  const q = useDeferredValue(f.q);
  const ts = useMemo(() => terms(q), [q]);
  const papers = index.value?.papers;

  // matches of the text, before the filter on the topic: the counts beside the topics follow the search
  const found = useMemo(() => (papers ?? []).flatMap(p => {
    if (f.decision && p.decision !== f.decision) return [];
    const rank = ts.length ? matchRank(p, ts) : 0;
    return rank == null ? [] : [{ p, rank }];
  }), [papers, ts, f.decision]);
  const areas = useMemo(() => {
    const n = new Map<string, number>((papers ?? []).map(p => [p.area, 0]));
    for (const { p } of found) n.set(p.area, (n.get(p.area) ?? 0) + 1);
    return [...n].sort((a, b) => a[0].localeCompare(b[0]));
  }, [papers, found]);
  const list = useMemo(() => {
    const l = found.filter(x => !f.area || x.p.area === f.area);
    const m = (p: PaperEntry, none: number) => mean(p.ratings) ?? none;
    const by: Record<Sort, (a: typeof l[0], b: typeof l[0]) => number> = {
      match: (a, b) => a.rank - b.rank,
      title: (a, b) => a.p.title.localeCompare(b.p.title),
      high: (a, b) => m(b.p, -1) - m(a.p, -1),
      low: (a, b) => m(a.p, 99) - m(b.p, 99),
      split: (a, b) => spread(b.p) - spread(a.p),
    };
    return l.sort(by[f.sort]).map(x => x.p);
  }, [found, f.area, f.sort]);

  // back to where the list was left
  const ready = !!papers;
  useEffect(() => { if (ready) box.current?.scrollTo(0, latest.current.scroll); }, [ready]);
  useEffect(() => () => { kept.set(year, latest.current); }, [year]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || (e.target as HTMLElement).matches?.("input, select, textarea")) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  if (!papers) return <main className="screen"><LoadState error={index.error} retry={index.retry} what={`the papers of ICLR ${year}`} /></main>;
  const scale = ratingScale(year);
  const dirty = !!(f.q || f.area || f.decision);
  return (
    <main className="screen" ref={box} onScroll={e => { latest.current = { ...latest.current, scroll: e.currentTarget.scrollTop }; }}>
      <div className="picker">
        <h1>ICLR {year} papers</h1>
        <div className="picker-search">
          <div className="searchfield">
            <Icon name="search" size={18} />
            <input ref={input} type="search" value={f.q} onChange={e => set({ q: e.target.value })} autoComplete="off" spellCheck={false}
              placeholder="Search by title, topic, keyword, abstract or ID" aria-label="Search the papers" />
          </div>
          <label className="area-select">Topic
            <select value={f.area} onChange={e => set({ area: e.target.value })}>
              <option value="">All topics</option>
              {areas.map(([a, n]) => <option key={a} value={a}>{sentence(a)} ({n})</option>)}
            </select>
          </label>
          <div className="list-bar">
            <span role="status"><b>{list.length.toLocaleString("en-US")}</b> {list.length === 1 ? "paper" : "papers"}{dirty && <> · <button className="link-btn" onClick={() => setF({ ...NONE, outcome: f.outcome, sort: f.sort })}>clear the search</button></>}</span>
            <span className="list-tools">
              <label className="check"><input type="checkbox" checked={f.outcome}
                onChange={e => set({ outcome: e.target.checked, decision: "" })} />Show decisions</label>
              {f.outcome && (
                <select value={f.decision} aria-label="Decision" onChange={e => set({ decision: e.target.value as Filters["decision"] })}>
                  <option value="">All decisions</option><option value="Accept">Accept</option><option value="Reject">Reject</option>
                </select>
              )}
              <label className="check">Sort by
                <select value={f.sort} onChange={e => set({ sort: e.target.value as Sort })}>
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </span>
          </div>
        </div>
        <div className="picker-body">
          <nav className="areas" aria-label="Topics">
            <h2>Topic</h2>
            <button aria-pressed={!f.area} onClick={() => set({ area: "" })}><span>All topics</span><span className="n">{found.length}</span></button>
            {areas.map(([a, n]) => (
              <button key={a} title={sentence(a)} aria-pressed={f.area === a} disabled={!n && f.area !== a} onClick={() => set({ area: f.area === a ? "" : a })}>
                <span>{sentence(a)}</span><span className="n">{n}</span>
              </button>
            ))}
          </nav>
          <section aria-label="Papers">
            {!list.length && (
              <p className="none">No paper matches. Try fewer words{f.area && <>, or <button className="link-btn" onClick={() => set({ area: "" })}>search all topics</button></>}.</p>
            )}
            <ol className="papers">
              {list.slice(0, f.shown).map(p => (
                <li key={p.id}>
                  <div className="paper-main">
                    <p className="paper-area">{sentence(p.area)}{f.outcome && <span className={`outcome ${p.decision}`}>{p.decision}</span>}</p>
                    <a className="paper-link" href={hrefOf({ year, paper: p.id })}>{mark(p.title, ts)}</a>
                    <p className="paper-tldr">{mark(plain(p.tldr) || `${plain(p.abstract).slice(0, 220)}…`, ts)}</p>
                    {p.keywords.length > 0 && (
                      <div className="kws">
                        {p.keywords.slice(0, 6).map((k, i) => <button key={i} onClick={() => { set({ q: `"${k}"`, area: "" }); box.current?.scrollTo(0, 0); }} title={`Search "${k}"`}>{mark(k, ts)}</button>)}
                      </div>
                    )}
                  </div>
                  <div className="paper-side">
                    <Ratings of={p.ratings} min={scale.min} max={scale.max} />
                    <p><span>{p.messages} messages</span> <span>{p.args} arguments</span></p>
                    <a className="paper-openreview" href={openReviewUrl(p.id)} target="_blank" rel="noopener noreferrer" title={`${p.id} on OpenReview (new tab)`}>OpenReview<Icon name="link" size={13} /></a>
                  </div>
                </li>
              ))}
            </ol>
            {list.length > f.shown && <button className="btn more" onClick={() => set({ shown: f.shown + PAGE })}>Show {Math.min(PAGE, list.length - f.shown)} more</button>}
          </section>
        </div>
      </div>
    </main>
  );
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Without the asterisks of the emphasis. */
const plain = (s: string) => s.replace(/(\*{1,2})(?=\S)([^*]+?)\1/g, "$2");

/** The final ratings of the reviewers: the mean, and one tile each, from red (lowest of the scale) to green. */
function Ratings({ of, min, max }: { of: (number | null)[]; min: number; max: number }) {
  const m = mean(of);
  return (
    <div className="ratings" title={`Final rating of each reviewer, on a scale from ${min} to ${max}`}>
      <p><b>{m == null ? "–" : m.toFixed(1)}</b> mean rating</p>
      <ul>{of.map((r, i) => {
        const c = r == null ? null : semColor((r - min) / (max - min));
        return <li key={i} style={c ? { background: c.bg, color: c.ink } : undefined}>{r ?? "–"}</li>;
      })}</ul>
    </div>
  );
}

/** The terms found, highlighted (only when folding keeps the length, so that the positions are the same). */
function mark(s: string, ts: string[]): ReactNode {
  const h = fold(s);
  if (!ts.length || h.length !== s.length) return s;
  const re = new RegExp(ts.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of h.matchAll(re)) {
    out.push(s.slice(at, m.index), <mark key={m.index}>{s.slice(m.index, m.index + m[0].length)}</mark>);
    at = m.index + m[0].length;
  }
  return [...out, s.slice(at)];
}
