import { useCallback, useMemo, useState } from "react";
import { useLoad } from "../App";
import { loadPaper } from "../lib/data";
import { reviewThreads } from "../lib/model";
import { replayOf } from "../lib/replay";
import { ROLES } from "../lib/roles";
import { openReviewUrl, removalUrl } from "../lib/forum";
import { hrefOf, readRoute, YEARS, type Year } from "../lib/route";
import Icon from "./Icon";
import Intro, { type Stage } from "./Intro";
import RoleIcon from "./RoleIcon";
import Skyline from "./Skyline";

const TURNS: { who: string; side: "rev" | "auth"; q: string }[] = [
  { who: "Reviewer 1 asks", side: "rev", q: "it would be nice to have a comparison with their method, highlighting the improvements over previous art" },
  { who: "The authors answer", side: "auth", q: "we have now added a further comprehensive comparison against the full NLOT method" },
  { who: "Reviewer 1 is convinced", side: "rev", q: "the comparison (and improvements) with respect NLOT provides a clear improvement over previous SOTA" },
];
let play = !readRoute().year && !matchMedia("(prefers-reduced-motion: reduce), (max-width: 760px)").matches && !seen();
function seen() { try { return !!sessionStorage.getItem("intro"); } catch { return false; } }

export default function VenuePage() {
  const [stage, setStage] = useState<Stage>(play ? "wait" : "done");
  const [opened] = useState(play);
  const [venue, setVenue] = useState<{ year: Year; on: boolean } | null>(null);
  const onStage = useCallback((s: Stage) => {
    if (s === "done") { play = false; try { sessionStorage.setItem("intro", "1"); } catch { play = false; } }
    setStage(s);
  }, []);
  const { value: p, error } = useLoad("2026/P5B97gZwRb", () => loadPaper("2026", "P5B97gZwRb"));
  const at = useMemo(() => p && replayOf(p, reviewThreads(p)[0]).steps.slice(0, 3).map(s => s.stance), [p]);
  const graph = useMemo(() => {
    if (!p) return undefined;
    const ids = reviewThreads(p)[0].messages.slice(0, 3).map(m => m.tid), spot = (nid: string): [number, number] => {
      const [id, ac] = nid.split("__AC"); return [ids.indexOf(id), +ac - 1];
    };
    return {
      sizes: reviewThreads(p)[0].messages.slice(0, 3).map(m => (m.text.match(/<AC\d+>/g) ?? []).length),
      links: p.edges.filter(e => e[3] === "thread").map(([a, b, label]) => ({ from: spot(a), to: spot(b), label })).filter(l => l.from[0] >= 0 && l.to[0] >= 0),
    };
  }, [p]);
  const W = 1140, H = 285, x = (i: number) => W * (i + 0.5) / 3, y = (v: number) => H - 14 - v * (H - 28);
  const line = at && `M${x(0)} ${y(at[0])}` + at.slice(1).map((v, i) => {
    const m = (x(i) + x(i + 1)) / 2; return `C${m} ${y(at[i])} ${m} ${y(v)} ${x(i + 1)} ${y(v)}`;
  }).join("");
  return (
    <main className={"screen venue" + (opened ? ` opening is-${stage}` : "")}>
      {stage !== "done" && <Intro graph={graph} failed={!!error} onStage={onStage} />}
      {venue && <Skyline key={venue.year} {...venue} />}
      <div className="home">
        <div className="home-top">
          <div>
            <h1>Read a peer review as the debate it is</h1>
            <p className="lead">Follow a paper from its first review to its decision, one reply at a time</p>
          </div>
          <nav className="home-choose" aria-label="Choose a paper">
            <span className="home-hint">
              <svg viewBox="0 0 30 34" width="30" height="34" aria-hidden="true"><path d="M27 9C15 8 9 15 9 29M3 22.5L9 29.5L15 22.5" /></svg>
              Choose a paper
              <svg viewBox="0 0 30 34" width="30" height="34" aria-hidden="true"><path d="M3 9C15 8 21 15 21 29M15 22.5L21 29.5L27 22.5" /></svg>
            </span>
            <span className="home-pair">{[...YEARS].reverse().map(y => <a key={y} href={hrefOf({ year: y })} onMouseEnter={() => setVenue({ year: y, on: true })} onFocus={() => setVenue({ year: y, on: true })}
              onMouseLeave={() => setVenue({ year: y, on: false })} onBlur={() => setVenue({ year: y, on: false })}>ICLR {y}</a>)}</span>
          </nav>
        </div>
        <section className="home-debate" aria-label="A real discussion">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Stance of the reviewer after each turn">
            <defs>
              <linearGradient id="home-g" x1="0" x2="0" y1={y(1)} y2={y(0)} gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="var(--sup)" /><stop offset=".42" stopColor="var(--sup)" /><stop offset=".58" stopColor="var(--att)" /><stop offset="1" stopColor="var(--att)" />
              </linearGradient>
            </defs>
            <line x1="0" x2={W} y1={y(0.5)} y2={y(0.5)} className="home-mid" />
            <text x="0" y={y(0.5) - 9} className="home-side yes">Accept</text><text x="0" y={y(0.5) + 21} className="home-side no">Reject</text>
            {line && <path d={line} className="home-line" stroke="url(#home-g)" pathLength={1} />}
            {at?.map((v, i) => (
              <g key={i} className="home-pt" style={{ animationDelay: `${0.35 + i * 0.55}s` }}>
                <circle cx={x(i)} cy={y(v)} r="8" className={v >= 0.5 ? "yes" : "no"} />
                <text x={x(i)} y={y(v) + (v > 0.7 || v < 0.5 ? 36 : -20)} textAnchor="middle">{v.toFixed(2)}</text>
              </g>
            ))}
          </svg>
          <ol>
            {TURNS.map((t, i) => (
              <li key={i} className={t.side} style={{ animationDelay: `${0.35 + i * 0.55}s` }}><b><RoleIcon role={ROLES.find(r => r.swatch === t.side)!} size={34} />{t.who}</b><q>{t.q}</q></li>
            ))}
          </ol>
          <a className="home-go" href={hrefOf({ year: "2026", paper: "P5B97gZwRb", role: "external" })}>Replay the whole discussion<Icon name="back" size={15} className="flip" /></a>
          <p className="home-source muted">Quotes from the discussion of <a href={openReviewUrl("P5B97gZwRb")} target="_blank" rel="noopener noreferrer">{p?.title ?? "this paper"}</a> on OpenReview.</p>
        </section>
        <About />
      </div>
    </main>
  );
}

function About() {
  return (
    <div className="home-notes muted">
      <p>This site shows only a sample of our data: 50 random papers per edition (25 accepted, 25 rejected), plus those cited in our paper. The full data will be released upon acceptance.</p>
      <p>
        Arguments and relations were annotated automatically by Qwen2.5-32B and can be wrong. The texts come from OpenReview, under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>; we only hid names and contacts, removed the
        passages that reveal the decision, shown as [...], and marked the arguments. Anyone can request the removal of a discussion by{" "}
        <a href={removalUrl()} target="_blank" rel="noopener noreferrer">opening an issue</a>, without giving a reason. Not affiliated with ICLR or OpenReview.
      </p>
    </div>
  );
}
