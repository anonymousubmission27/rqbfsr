import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { COMPARE_COLS as COLS, REVIEW_KEYS, reviewerDetail, reviewerMeans, type ReviewKey } from "../lib/compare";
import HoverCard, { ReviewerFormula, SemMeanFormula } from "./HoverCard";
import { aspectWeightsText, fmtScore, type AspectWeights, type MetaScore } from "../lib/model";
import {
  CANCELLED, COMPARE_RUNS, compareSemantics, PARAMS_LABEL, semColor, usesGamma, usesParams,
  type CompareResult, type CompareRun, type SemSettings, type SemStatus,
} from "../lib/semantics";
import type { GraphIndex, Paper } from "../lib/types";

interface Props {
  paper: Paper;
  g: GraphIndex;
  col: string;
  scoreCols: string[];
  meta: MetaScore;
  settings: SemSettings;
  /** initial weights of the criteria */
  aspW: AspectWeights;
  /** threads (reviewers) hidden in the graph: left out of the mean of the reviewers too */
  hiddenThreads: number[];
  onClose: () => void;
}

const semStyle = (v: number) => { const c = semColor(v); return { background: c.bg, color: c.ink, borderColor: c.border }; };
export const Val = ({ v }: { v: number | null | undefined }) =>
  (v == null ? <span className="muted">–</span> : <span className="sem-val" style={semStyle(v)}>{fmtScore(+v.toFixed(3))}</span>);

/**
 * Comparison of the gradual semantics: the Acceptance and the three criteria (mean of the reviewers) with each semantics,
 * on the graph in use and with the same weights and parameters, and below the mean of the reviewers' normalised
 * official scores (rating for Acceptance).
 */
export default function CompareDialog({ paper, g, col, scoreCols, meta, settings, aspW, hiddenThreads, onClose }: Props) {
  const [res, setRes] = useState<CompareResult | null>(null);
  const [status, setStatus] = useState<SemStatus | null>("running");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // computed when the dialog opens, and again when the graph or the weights change behind it
  useEffect(() => {
    let live = true;
    setStatus("running");
    setError(null);
    compareSemantics(paper, g, col, scoreCols, settings, st => { if (live) setStatus(st); }, meta, aspW)
      .then(r => { if (live) setRes(r); })
      .catch((err: Error) => { if (live) setError(err.message === CANCELLED ? "Computation cancelled." : err.message); })
      .finally(() => { if (live) setStatus(null); });
    return () => { live = false; };
  }, [paper, g, col, scoreCols, meta, settings, aspW, attempt]);

  const hiddenNames = useMemo(
    () => new Set(paper.threads.filter(t => hiddenThreads.includes(t.i)).map(t => t.name)), [paper, hiddenThreads]);
  const rev = useMemo(() => reviewerMeans(paper, hiddenNames), [paper, hiddenNames]);
  const nHidden = hiddenNames.size;
  // mean of the gradual semantics for each column, over the semantics computed (those not converged included)
  const semMean = useMemo(() => {
    const out: Record<string, number | null> = {};
    for (const c of COLS) {
      const vs = (res?.rows ?? []).map(r => r.values[c.node]).filter((v): v is number => v != null && Number.isFinite(v));
      out[c.node] = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
    }
    return out;
  }, [res]);
  // value of each semantics for a node, for the card of the mean
  const semRows = (node: string) => COMPARE_RUNS.map(run => ({
    label: run.label, v: res?.rows.find(r => r.key === run.key)?.values[node] ?? null,
  }));

  // Esc closes; the other keys do not reach the shortcuts of the graph behind the dialog
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeBtn.current?.focus();
    const key = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [onClose]);

  // while the dialog is open nothing behind it moves: the wheel / trackpad and the touch gestures scroll at most the
  // table of the dialog (never the page or the graph), and a click outside closes it only once it is complete (the
  // release of the button does not reach the graph either)
  const veil = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const downOnVeil = useRef(false);
  useEffect(() => {
    const el = veil.current;
    if (!el) return;
    // a scroll that the dialog cannot take (outside it, or at the end of its scroll) is not passed on to the page
    const scrollable = (target: EventTarget | null, dy: number, dx: number) => {
      for (let n = target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        const y = n.scrollHeight > n.clientHeight && /(auto|scroll)/.test(getComputedStyle(n).overflowY);
        const x = n.scrollWidth > n.clientWidth && /(auto|scroll)/.test(getComputedStyle(n).overflowX);
        if (y && ((dy < 0 && n.scrollTop > 0) || (dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1))) return true;
        if (x && ((dx < 0 && n.scrollLeft > 0) || (dx > 0 && n.scrollLeft + n.clientWidth < n.scrollWidth - 1))) return true;
      }
      return false;
    };
    const wheel = (e: WheelEvent) => {
      e.stopPropagation();
      if (!scrollable(e.target, e.deltaY, e.deltaX)) e.preventDefault();
    };
    let ty = 0, tx = 0;
    const touchStart = (e: TouchEvent) => { ty = e.touches[0]?.clientY ?? 0; tx = e.touches[0]?.clientX ?? 0; };
    const touchMove = (e: TouchEvent) => {
      e.stopPropagation();
      const t = e.touches[0];
      if (!t || !scrollable(e.target, ty - t.clientY, tx - t.clientX)) e.preventDefault();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touchStart, { passive: true });
    el.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touchStart);
      el.removeEventListener("touchmove", touchMove);
    };
  }, []);
  const outside = (target: EventTarget) => !box.current?.contains(target as Node);

  // aggregation of a run: from its own params (DReLU), or those of the menu for the semantics that use them
  const paramsOf = (r: CompareRun) =>
    [usesParams(r.sem) && PARAMS_LABEL[r.params ?? settings.params], usesGamma(r.sem) && `γ ${settings.gamma}`].filter(Boolean).join(" · ") || "—";
  const notConverged = res?.rows.filter(r => !r.converged) ?? [];
  const scale = (k: ReviewKey) => (rev.scales[k] ? `${k} ${rev.scales[k]![0]}–${rev.scales[k]![1]}` : null);

  return createPortal(
    <div className="gcompare-veil" ref={veil}
      onPointerDown={e => { e.preventDefault(); downOnVeil.current = outside(e.target); }}
      onClick={e => { if (downOnVeil.current && outside(e.target)) onClose(); downOnVeil.current = false; }}
      onContextMenu={e => { if (outside(e.target)) e.preventDefault(); }}>
      <div className="gcompare" ref={box} onPointerDown={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="gcompare-title">
        <div className="lg-head">
          <b id="gcompare-title">Comparison of the semantics</b>
          <span className="muted">{paper.paper_id}</span>
          {status && <span className="spin sem-spin" title={status === "loading" ? "Loading the engine…" : "Computing…"} />}
          <button ref={closeBtn} className="lg-toggle" onClick={onClose} title="Close  ( Esc )" aria-label="Close">×</button>
        </div>
        <p className="gsem-note muted">
          Acceptance of the paper under each gradual semantics, and the three criteria as the mean of the reviewers shown.
          Starting strength: the annotated one for each argument, criteria {aspectWeightsText(aspW)}, ε {settings.epsilon}. Below, the mean of
          the semantics and the reviewers' mean scores rescaled to 0–1; the rating is compared with Acceptance.
        </p>
        {error && (
          <div className="error">{error}{" "}
            <button className="link-btn" onClick={() => setAttempt(a => a + 1)}>Try again</button></div>
        )}
        <div className="gcompare-table">
          <table>
            <thead>
              <tr>
                <th>Semantics</th>
                <th>Parameters</th>
                {COLS.map(c => (
                  <th key={c.node}>{c.node}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_RUNS.map(run => {
                const row = res?.rows.find(r => r.key === run.key);
                return (
                  <tr key={run.key}>
                    <td className="gcompare-name">{run.label}{row && !row.converged && " *"}</td>
                    <td className="muted">{paramsOf(run)}</td>
                    {COLS.map(c => <td key={c.node}>{row ? <Val v={row.values[c.node]} /> : <span className="muted">…</span>}</td>)}
                  </tr>
                );
              })}
            </tbody>
            <tbody className="gcompare-rev">
              <tr>
                <td className="gcompare-name">Mean of the semantics</td>
                <td className="muted">{COMPARE_RUNS.length} runs</td>
                {COLS.map(c => (
                  <td key={c.node}>
                    {res
                      ? <HoverCard card={<SemMeanFormula node={c.node} rows={semRows(c.node)} />}><Val v={semMean[c.node]} /></HoverCard>
                      : <span className="muted">…</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="gcompare-name">Mean of the reviewers</td>
                <td className="muted">rescaled</td>
                {COLS.map(c => (
                  <td key={c.node}>
                    <HoverCard card={<ReviewerFormula d={reviewerDetail(rev, c.key)} />}>
                      <Val v={rev.mean[c.key]} /> <span className="muted small">{c.key}</span>
                    </HoverCard>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="gcompare-foot muted">
          {notConverged.length > 0 && (
            <span>* no convergence within the iteration limit (epsilon {settings.epsilon}): values of the last iteration.</span>
          )}
          {res && res.missing > 0 && <span>{res.missing} nodes without a score: weight 0.</span>}
          <span>Under Euler and MLP-based, starting strengths are kept between 0.1 and 0.9: at 0 or 1 they could never move.</span>
          <span>
            Reviewers' scores rescaled on the scale of the review form: {REVIEW_KEYS.map(scale).filter(Boolean).join(", ")}; mean
            of {rev.reviewers.length} reviewers{nHidden > 0 ? `, without the ${nHidden} hidden in the graph` : ""}. Hover a mean to see how it is computed.
          </span>
        </div>
      </div>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}
