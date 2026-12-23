import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ASPECTS, DEFAULT_ASPECT_WEIGHTS, aspectWeightsText, type Aspect, type AspectWeights, type MetaScore } from "../lib/model";
import { oneOf, usePref } from "../lib/prefs";
import {
  CANCELLED, DEFAULT_SETTINGS, EXT_SEMS, GRAD_PARAMS, GRAD_SEMS, PARAMS_LABEL, cancelSemantics, computeSemantics, usesGamma, usesParams, warmupSemantics,
  type SemResult, type SemSettings, type SemStatus,
} from "../lib/semantics";
import type { GraphIndex, Paper } from "../lib/types";
import CompareDialog from "./CompareDialog";
import Icon from "./Icon";

interface Props {
  paper: Paper;
  g: GraphIndex;
  /** score column used as the initial weights of the gradual semantics */
  col: string;
  scoreCols: string[];
  /** score of the meta-review in the initial weights */
  meta: MetaScore;
  /** initial weights of the criteria (Soundness, Presentation, Contribution), changed in this menu */
  aspW: AspectWeights;
  onAspW: (w: AspectWeights) => void;
  /** threads (reviewers) hidden in the graph */
  hiddenThreads: number[];
  active: boolean;
  onResult: (r: SemResult) => void;
  onClear: () => void;
}

const validSettings = (v: unknown): boolean => {
  if (!v || typeof v !== "object") return false;
  const s = v as SemSettings;
  return oneOf("ext", "gradual")(s.family) && EXT_SEMS.some(([k]) => k === s.ext) && GRAD_SEMS.some(([k]) => k === s.grad)
    && GRAD_PARAMS.includes(s.params) && typeof s.gamma === "number" && typeof s.epsilon === "number";
};

/**
 * "Semantics" button of the graph toolbar and its menu: family (extension-based / gradual), semantics and parameters,
 * then "Compute". The settings are remembered in this browser.
 */
export default function SemanticsMenu({ paper, g, col, scoreCols, meta, aspW, onAspW, hiddenThreads, active, onResult, onClear }: Props) {
  const [open, setOpen] = useState(false);
  const [s, setS] = usePref<SemSettings>("sem-settings", DEFAULT_SETTINGS, validSettings);
  // gamma / epsilon are typed as text, so that an empty or partial number can be edited
  const [gamma, setGamma] = useState(String(s.gamma));
  const [epsilon, setEpsilon] = useState(String(s.epsilon));
  // initial strengths of the criteria typed as text too; a valid value is applied at once (as the score of the meta-review):
  // a semantics shown on the graph and the comparison open are computed again
  const [asp, setAsp] = useState<Record<string, string>>(() => Object.fromEntries(ASPECTS.map(a => [a, String(aspW[a])])));
  const aspKey = ASPECTS.map(a => aspW[a]).join(",");
  const typeAsp = (a: Aspect, v: string) => {
    setAsp(x => ({ ...x, [a]: v }));
    const n = Number(v);
    if (v.trim() !== "" && n >= 0 && n <= 1 && n !== aspW[a]) onAspW({ ...aspW, [a]: n });
  };
  const resetAsp = () => {
    setAsp(Object.fromEntries(ASPECTS.map(a => [a, String(DEFAULT_ASPECT_WEIGHTS[a])])));
    if (ASPECTS.some(a => aspW[a] !== DEFAULT_ASPECT_WEIGHTS[a])) onAspW(DEFAULT_ASPECT_WEIGHTS);
  };
  const [status, setStatus] = useState<SemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // the engine starts loading as soon as the menu opens; closes on a click outside and on Esc
  useEffect(() => {
    if (!open) return;
    warmupSemantics();
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    addEventListener("pointerdown", down);
    addEventListener("keydown", key, true);
    return () => { removeEventListener("pointerdown", down); removeEventListener("keydown", key, true); };
  }, [open]);

  // the result of a computation whose graph or weights changed meanwhile (meta-review shown / hidden, other score), or
  // whose graph view went away (other paper, text view), is ignored: it would belong to another graph. The worker is
  // not stopped, so that the other computations queued on it (comparison, recomputation of the graph) go on
  const runId = useRef(0);
  useEffect(() => () => { runId.current++; setStatus(null); }, [g, col, meta, aspKey]);
  // settings of the comparison open (null: dialog closed)
  const [compare, setCompare] = useState<SemSettings | null>(null);
  const closeCompare = useCallback(() => setCompare(null), []);

  // the menu is aligned to the right of the button; on a narrow screen it is moved back inside the window
  const pop = useRef<HTMLDivElement>(null);
  // and its height is limited to the space below the button, inside the box that clips it (the graph area hides its
  // overflow), scrolling within: it is never cut by the page
  const [shift, setShift] = useState(0);
  const [maxH, setMaxH] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open || !pop.current) { setShift(0); setMaxH(null); return; }
    const place = () => {
      const el = pop.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setShift(s => { const left = r.left - s; return left < 8 ? 8 - left : 0; });
      const clip = el.closest(".main")?.getBoundingClientRect();
      const bottom = Math.min(innerHeight, clip?.bottom ?? innerHeight);
      setMaxH(Math.max(160, bottom - r.top - 10));
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [open]);

  const gradual = s.family === "gradual";
  const g1 = Number(gamma), e1 = Number(epsilon);
  const gammaOk = !usesGamma(s.grad) || (gamma.trim() !== "" && g1 >= 0 && g1 <= 1);
  const epsOk = epsilon.trim() !== "" && e1 > 0 && e1 <= 1;
  const aspOk = (a: string) => asp[a].trim() !== "" && Number(asp[a]) >= 0 && Number(asp[a]) <= 1;
  const aspValid = ASPECTS.every(aspOk);
  const ok = !gradual || (gammaOk && epsOk && aspValid);
  // the comparison runs every gradual semantics: gamma (DReLU, DDReLU) and epsilon must be valid whatever the family
  const gammaValid = gamma.trim() !== "" && g1 >= 0 && g1 <= 1;
  const openCompare = () => {
    if (!gammaValid || !epsOk || !aspValid) return;
    const next: SemSettings = { ...s, gamma: g1, epsilon: e1 };
    setS(next);
    setOpen(false);
    setCompare(next);
  };

  const run = () => {
    if (!ok) return;
    const next: SemSettings = gradual ? { ...s, gamma: usesGamma(s.grad) ? g1 : s.gamma, epsilon: e1 } : s;
    setS(next);
    setError(null);
    setStatus("running");
    const id = ++runId.current;
    const mine = () => id === runId.current;
    computeSemantics(paper, g, col, scoreCols, next, st => { if (mine()) setStatus(st); }, meta, aspW)
      .then(r => {
        if (!mine()) return;
        if (r.labelings && !r.labelings.length) throw new Error("This semantics has no labelling here (for example, stable without extensions).");
        onResult(r);
        setOpen(false);
      })
      .catch((err: Error) => { if (mine() && err.message !== CANCELLED) setError(err.message); })
      .finally(() => { if (mine()) setStatus(null); });
  };

  const busy = status !== null;
  return (
    <div className="gsem" ref={box}>
      <button aria-pressed={active} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)}
        title="Compute an argumentation semantics and colour the nodes">
        <Icon name="sliders" />Semantics{busy && <span className="spin" aria-hidden="true" />}
      </button>
      {open && (
        <div className="gsem-pop" role="dialog" aria-label="Semantics" ref={pop}
          style={{ ...(shift ? { transform: `translateX(${shift}px)` } : {}), ...(maxH != null ? { maxHeight: maxH } : {}) }}>
          <div className="segmented small" role="group" aria-label="Kind of semantics">
            <button aria-pressed={!gradual} onClick={() => setS({ ...s, family: "ext" })}>Extensions · BAF</button>
            <button aria-pressed={gradual} onClick={() => setS({ ...s, family: "gradual" })}>Gradual · QBAF</button>
          </div>
          {gradual ? (
            <div className="gsem-grid">
              <label htmlFor="sem-grad">Semantics</label>
              <select id="sem-grad" value={s.grad} onChange={e => setS({ ...s, grad: e.target.value as SemSettings["grad"] })}>
                {GRAD_SEMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <label htmlFor="sem-eps">Epsilon</label>
              <input id="sem-eps" type="number" step="0.01" min="0" max="1" value={epsilon} aria-invalid={!epsOk}
                onChange={e => setEpsilon(e.target.value)} />
              <label htmlFor="sem-params">Params</label>
              <select id="sem-params" value={s.params} disabled={!usesParams(s.grad)}
                onChange={e => setS({ ...s, params: e.target.value as SemSettings["params"] })}>
                {GRAD_PARAMS.map(k => <option key={k} value={k}>{k} ({PARAMS_LABEL[k]})</option>)}
              </select>
              <label htmlFor="sem-gamma">Gamma</label>
              <input id="sem-gamma" type="number" step="0.1" min="0" max="1" value={gamma} aria-invalid={!gammaOk}
                disabled={!usesGamma(s.grad)} onChange={e => setGamma(e.target.value)} />
              {ASPECTS.map(a => (
                <WeightInput key={a} name={a} value={asp[a]} ok={aspOk(a)} onChange={v => typeAsp(a, v)} />
              ))}
            </div>
          ) : null}
          {!gradual && (
            <div className="gsem-grid">
              <label htmlFor="sem-ext">Semantics</label>
              <select id="sem-ext" value={s.ext} onChange={e => setS({ ...s, ext: e.target.value as SemSettings["ext"] })}>
                {EXT_SEMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          )}
          <p className="gsem-note muted">
            {gradual
              ? <>Starting strength: the annotated one for each argument; criteria {aspectWeightsText(aspW)} in every thread. All values between 0 and 1.
                {" "}<button className="link-btn" onClick={resetAsp}>Reset the weights</button></>
              : <>Each argument is labelled IN, OUT or UNDEC; supports extend the attacks.</>}
          </p>
          {error && <div className="error">{error}</div>}
          <div className="gsem-actions">
            {active && !busy && <button className="link-btn" onClick={() => { onClear(); setOpen(false); }}
              title="Remove the semantics from the graph">Remove</button>}
            <span className="gsem-status muted">
              {status === "loading" && "Loading the engine…"}
              {status === "running" && "Computing…"}
            </span>
            <button className="btn" onClick={openCompare} disabled={!gammaValid || !epsOk || !aspValid}
              title="Compare every gradual semantics with the reviewers' mean scores">
              Compare
            </button>
            {busy
              ? <button className="btn" onClick={cancelSemantics}>Cancel</button>
              : <button className="btn primary-sm" onClick={run} disabled={!ok}>Compute</button>}
          </div>
        </div>
      )}
      {compare && (
        <CompareDialog paper={paper} g={g} col={col} scoreCols={scoreCols} meta={meta} settings={compare} aspW={aspW}
          hiddenThreads={hiddenThreads} onClose={closeCompare} />
      )}
    </div>
  );
}

/** Initial strength of a criterion in the grid of the menu. */
function WeightInput({ name, value, ok, onChange }: { name: string; value: string; ok: boolean; onChange: (v: string) => void }) {
  const id = `sem-asp-${name.toLowerCase()}`;
  return (
    <>
      <label htmlFor={id}>{name}</label>
      <input id={id} type="number" step="0.1" min="0" max="1" value={value} aria-invalid={!ok} onChange={e => onChange(e.target.value)} />
    </>
  );
}
