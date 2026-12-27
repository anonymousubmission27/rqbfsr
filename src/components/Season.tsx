import data from "../lib/activity.json";
import type { Year } from "../lib/route";

// One edition on the line of time of the first page: from 1 October to 31 January, how many messages were written each
// day, in the colours of the ring (reviewers, authors, meta-reviews), and the day of the decisions. The numbers come from
// scripts/activity.py; the height is per paper, on the same scale in the three editions, which have different numbers of papers.

const SIDES = ["rev", "auth", "meta"] as const;
const W = 246, H = 100;

/** Weighted mean over the days around, so that weekends do not cut the profile into teeth. */
function smooth(v: number[]): number[] {
  return v.map((_, i) => {
    let sum = 0, tot = 0;
    for (let k = -5; k <= 5; k++) if (v[i + k] != null) { const w = Math.exp(-(k * k) / 6); sum += w * v[i + k]; tot += w; }
    return sum / tot;
  });
}
const layers = (y: Year) => {
  let base = data[y].rev.map(() => 0);
  return SIDES.map(side => { const low = base, high = smooth(data[y][side]).map((x, i) => x / data[y].papers + low[i]); base = high; return { side, low, high }; });
};
const ALL = { "2025": layers("2025"), "2026": layers("2026"), "2027": layers("2027") };
const TOP = Math.max(...Object.values(ALL).flatMap(l => l[2].high));

export default function Season({ year }: { year: Year }) {
  const n = data[year].rev.length, x = (i: number) => (i * W / (n - 1)).toFixed(1), y = (v: number) => (H - v / TOP * (H - 4)).toFixed(1);
  const month = [0, 31, 61, 92];
  return (
    <span className="season" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {ALL[year].map(({ side, low, high }) => (
          <path key={side} className={side} d={`M${high.map((v, i) => `${x(i)} ${y(v)}`).join("L")}L${low.map((v, i) => `${x(i)} ${y(v)}`).reverse().join("L")}Z`} />
        ))}
      </svg>
      <span className="season-axis">
        {month.map(d => <i key={d} style={{ left: `${100 * d / (n - 1)}%` }} />)}
        <b style={{ left: `${100 * data[year].decision / (n - 1)}%` }} />
      </span>
      <span className="season-ends"><span>Oct {Number(year) - 1}</span><span>Jan {year}</span></span>
    </span>
  );
}
