import { useEffect, useState } from "react";
import { useLoad } from "../App";
import { loadPaper } from "../lib/data";
import { ROLES } from "../lib/roles";
import { hrefOf, YEARS, type Year } from "../lib/route";
import Ring from "./Ring";
import Season from "./Season";
import SourceNote from "./SourceNote";

/** Papers of each edition in public/data, so that the first page loads no index. */
const PAPERS: Record<Year, number> = { "2025": 2000, "2026": 2000, "2027": 4000 };
/** A real discussion of each edition, drawn on the first page. */
const SAMPLE: Record<Year, string> = { "2025": "vf5aUZT0Fz", "2026": "yirunib8l8", "2027": "7IjRIR4OYu" };
const TURN_MS = 3200;

export default function VenuePage() {
  const [year, setYear] = useState<Year>("2026");
  const [k, setK] = useState(0);
  // the ring goes round the five perspectives by itself until the reader takes over
  const [auto, setAuto] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setK(i => (i + 1) % ROLES.length), TURN_MS);
    return () => clearInterval(t);
  }, [auto]);
  const { value: paper } = useLoad(`${year}/${SAMPLE[year]}`, () => loadPaper(year, SAMPLE[year]));
  const role = ROLES[k];
  const pick = (i: number) => { setAuto(false); setK(i); };
  return (
    <main className="screen">
      <div className="home">
        <div className="home-main">
          <h1>The same peer review, seen from five sides</h1>
          <p className="lead">Pick an edition of ICLR, then a paper, then whose eyes to read its discussion with.</p>
          <ol className="years">
            {YEARS.map(y => (
              <li key={y} className={y === year ? "on" : undefined} onMouseEnter={() => setYear(y)} onFocus={() => setYear(y)}>
                <a href={hrefOf({ year: y })}>
                  <Season year={y} />
                  <span className="year-name"><small>ICLR</small> {y}</span>
                  <span className="year-n">{PAPERS[y].toLocaleString("en-US")} papers</span>
                </a>
              </li>
            ))}
          </ol>
          <p className="years-key">Daily messages per paper: <span className="k rev">reviewers</span> <span className="k auth">authors</span> <span className="k meta">meta-reviews</span> <span className="k dec">decisions</span></p>
        </div>
        <figure className="home-ring">
          <div className="ring-box">{paper && <Ring paper={paper} role={role.id} reviewer={role.id === "reviewer" ? paper.threads.find(t => t.review)?.i ?? null : null} labels decided={role.id === "chair"} />}</div>
          <div className="ring-roles" role="group" aria-label="Perspective shown in the ring">
            {ROLES.map((r, i) => <button key={r.id} aria-pressed={i === k} onClick={() => pick(i)} onMouseEnter={() => pick(i)} data-name={r.name}>{r.name}</button>)}
          </div>
          <figcaption>
            {/* all of them in the same place, one visible: the longest keeps the room, and the page never moves */}
            {ROLES.map(r => <span key={r.id} className={r === role ? "on" : undefined} aria-hidden={r !== role}>
            <b>{r.short[0].toUpperCase() + r.short.slice(1)}.</b>{" "}
            {r.id === "chair" ? <>The dashed circle goes around every thread: the program chair reads them all, then decides. In the middle, the decision of the venue.</> : <>One sector per reviewer, with the authors' replies, and one for the meta-review: separate graphs of arguments joined by <span className="sup">support</span> or <span className="att">attack</span>. In the middle, the outcome they predict.</>}
            </span>)}
          </figcaption>
        </figure>
      </div>
      <p className="home-note muted">
        Arguments and relations were annotated automatically by Qwen2.5-32B and can be wrong. Names of authors and public
        commenters are hidden; the anonymous OpenReview IDs are kept. Not affiliated with ICLR or OpenReview.
      </p>
      <SourceNote />
    </main>
  );
}
