import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ReviewerDetail } from "../lib/compare";

/**
 * A value with a card shown at once on hover (and on keyboard focus): unlike the native title, it appears without
 * delay, holds a formatted formula and is never cut by a scrolling table (it is placed in a portal, inside the window).
 */
export default function HoverCard({ card, children }: { card: ReactNode; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const show = () => { if (anchor.current) setAt(anchor.current.getBoundingClientRect()); };
  const hide = () => setAt(null);
  return (
    <span className="hc-anchor" ref={anchor} tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {at && createPortal(<Card at={at}>{card}</Card>, document.fullscreenElement ?? document.body)}
    </span>
  );
}

/** The card below the anchor, or above it when there is no room; always inside the window. */
function Card({ at, children }: { at: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [xy, setXy] = useState({ x: at.left, y: at.bottom + 6 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = Math.max(8, Math.min(at.left, innerWidth - w - 8));
    const below = at.bottom + 6;
    const y = below + h > innerHeight - 8 ? Math.max(8, at.top - h - 6) : below;
    setXy({ x, y });
  }, [at]);
  return <div className="hc-card" role="tooltip" ref={ref} style={{ left: xy.x, top: xy.y }}>{children}</div>;
}

const f4 = (v: number) => v.toFixed(4);

/** Card of the mean of the reviewers: original score -> normalisation -> value, then the mean written out. */
export function ReviewerFormula({ d }: { d: ReviewerDetail }) {
  return (
    <div className="hc-formula">
      <div className="hc-title">
        <b>{d.key}</b>
        {d.scale
          ? <> · scale {d.scale[0]}–{d.scale[1]} · rescaled = (score − {d.scale[0]}) / ({d.scale[1]} − {d.scale[0]})</>
          : <> · rescaled to [0, 1]</>}
      </div>
      <table>
        <thead><tr><th>Reviewer</th><th>Score</th><th>Rescaling</th><th>Value</th></tr></thead>
        <tbody>
          {d.rows.map(r => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.raw ?? "–"}</td>
              <td className="muted">{r.formula ?? "–"}</td>
              <td><b>{r.norm == null ? "–" : f4(r.norm)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="hc-mean">
        {d.mean == null ? "Mean: –" : (
          <>Mean = ({d.values.map(f4).join(" + ")}) / {d.values.length} = {f4(d.sum)} / {d.values.length} = <b>{f4(d.mean)}</b></>
        )}
      </div>
    </div>
  );
}

/** Card of the mean of the semantics for a node: the value of each semantics, then the mean written out. */
export function SemMeanFormula({ node, rows }: { node: string; rows: { label: string; v: number | null }[] }) {
  const xs = rows.map(r => r.v).filter((v): v is number => v != null && Number.isFinite(v));
  const sum = xs.reduce((a, b) => a + b, 0);
  return (
    <div className="hc-formula">
      <div className="hc-title"><b>{node}</b> · mean of the gradual semantics</div>
      <table>
        <thead><tr><th>Semantics</th><th>Value</th></tr></thead>
        <tbody>
          {rows.map(r => <tr key={r.label}><td>{r.label}</td><td><b>{r.v == null ? "–" : f4(r.v)}</b></td></tr>)}
        </tbody>
      </table>
      <div className="hc-mean">
        {xs.length ? <>Mean = ({xs.map(f4).join(" + ")}) / {xs.length} = {f4(sum)} / {xs.length} = <b>{f4(sum / xs.length)}</b></> : "Mean: –"}
      </div>
    </div>
  );
}
