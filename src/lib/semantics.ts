// Argumentation semantics with the computation logic of argumentation-designer (licence in argsem/solver.py),
// run in the browser (see semantics.worker.ts and argsem/). Same semantics and parameters as its web interface:
// - extension-based (BAF): labelings in / out / undec of the arguments, with the support handled by the backend;
// - gradual (QBAF): a strength in [0, 1] for each argument, from its initial weight (the score) and the relations.
// Every node gets a value in [0, 1] for the colours: the strength, or 1 in / 0.5 undec / 0 out.

import { ASPECTS, DEFAULT_ASPECT_WEIGHTS, META, criterionId, scoreOf, type AspectWeights, type MetaScore } from "./model";
import { withMeans } from "./evaluation";
import type { GraphIndex, Paper } from "./types";

export type ExtSem = "grounded" | "complete" | "preferred" | "stable";
export type GradSem = "drl" | "ddr" | "eul" | "dfq" | "mlp" | "qen";
export type GradParams = "sum" | "max" | "deltamax" | "deltasum";
export type SemFamily = "ext" | "gradual";

export const EXT_SEMS: [ExtSem, string][] = [
  ["grounded", "Grounded"], ["complete", "Complete"], ["preferred", "Preferred"], ["stable", "Stable"],
];
export const GRAD_SEMS: [GradSem, string][] = [
  ["drl", "DReLU"], ["ddr", "DDReLU"], ["eul", "Euler"], ["dfq", "DFQuAD"], ["mlp", "MLP-based"], ["qen", "Quadratic Energy"],
];
export const GRAD_PARAMS: GradParams[] = ["sum", "max", "deltamax", "deltasum"];
/**
 * The aggregation each params value really computes in solveBAF.py: "sum" the plain sum α = α+ − α−; "max" has no
 * branch of its own and falls into the formula of deltasum, δsum = α·|α| / (α+ + α−); "deltamax" is δmax =
 * α·|α| / max(α+, α−). Named as in the DReLU paper (Alfano et al.), where drl sum / drl max use δsum / δmax.
 */
export const PARAMS_LABEL: Record<GradParams, string> = { sum: "Σ", max: "δsum", deltamax: "δmax", deltasum: "δsum" };
// as in the frontend of argumentation-designer: these semantics ignore gamma / params
/**
 * Runs of the comparison: DReLU three times (aggregations Σ, δsum, δmax), then the semantics that have no params.
 * Each run uses its own params when it has them, otherwise those of the menu (ignored by these semantics anyway).
 * The labels name the aggregation computed (PARAMS_LABEL), not the params passed: "drl-max" passes "max", which
 * solveBAF.py computes as δsum (drl sum of the DReLU paper); "drl-dmax" is drl max of the paper.
 */
export interface CompareRun { key: string; sem: GradSem; params?: GradParams; label: string }
export const COMPARE_RUNS: CompareRun[] = [
  { key: "drl-sum", sem: "drl", params: "sum", label: "DReLU · Σ" },
  { key: "drl-max", sem: "drl", params: "max", label: "DReLU · δsum" },
  { key: "drl-dmax", sem: "drl", params: "deltamax", label: "DReLU · δmax" },
  { key: "eul", sem: "eul", label: "Euler" },
  { key: "dfq", sem: "dfq", label: "DFQuAD" },
  { key: "mlp", sem: "mlp", label: "MLP-based" },
  { key: "qen", sem: "qen", label: "Quadratic Energy" },
];
export const usesGamma = (s: GradSem): boolean => !["eul", "dfq", "qen", "mlp"].includes(s);
export const usesParams = (s: GradSem): boolean => !["eul", "dfq", "mlp"].includes(s);
export const semLabel = (s: ExtSem | GradSem): string =>
  [...EXT_SEMS, ...GRAD_SEMS].find(([k]) => k === s)?.[1] ?? s;

export interface SemSettings {
  family: SemFamily;
  ext: ExtSem;
  grad: GradSem;
  params: GradParams;
  gamma: number;
  epsilon: number;
}

export const DEFAULT_SETTINGS: SemSettings = { family: "gradual", ext: "grounded", grad: "drl", params: "max", gamma: 1, epsilon: 0.01 };

export type Label = "in" | "un" | "ou";

export interface SemResult {
  settings: SemSettings;
  /** score column used as the initial weights ("" = none: weight 0) */
  col: string;
  /** score given to the meta-review in the initial weights */
  meta: MetaScore;
  /** initial weights of the criteria */
  aspects: AspectWeights;
  /** gradual: strength of each node id */
  strength?: Record<string, number>;
  /** gradual: iterations made, and whether the scores converged within the limit of the solver */
  iterations?: number;
  converged?: boolean;
  /** extension-based: the labelings, each a label per node id */
  labelings?: Record<string, Label>[];
  /** nodes without a score in col, sent with weight 0 */
  missing: number;
}

export const LABEL_VALUE: Record<Label, number> = { in: 1, un: 0.5, ou: 0 };
export const LABEL_NAME: Record<Label, string> = { in: "IN", un: "UNDEC", ou: "OUT" };
const LABEL_RANK: Record<Label, number> = { in: 0, ou: 1, un: 2 };

/**
 * Input of the solver: the graph in use with ASP-safe names (a0, a1, ...; the export names may start with a capital
 * or a digit, which clingo reads as variables or numbers). Extension-based semantics take arg/1, gradual ones
 * arg(name, weight) with the weight in [0, 1].
 */
export function semanticsInput(
  p: Paper, g: GraphIndex, col: string, scoreCols: string[], weighted: boolean, meta: MetaScore = "fixed",
  aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
) {
  // stances and Acceptance are means, not arguments
  const ids = Object.keys(g.node).filter(id => g.node[id].kind !== "stance" && g.node[id].kind !== "dec");
  const name = new Map(ids.map((id, i) => [id, `a${i}`]));
  let missing = 0;
  const weight = (id: string) => {
    const v = col ? scoreOf(p, id, col, scoreCols, meta, aspW) : null;
    if (v == null || !Number.isFinite(v)) { missing++; return 0; }
    return Math.min(1, Math.max(0, v));
  };
  const lines = [
    ...ids.map(id => (weighted ? `arg(${name.get(id)}, ${weight(id)}).` : `arg(${name.get(id)}).`)),
    ...g.edges.filter(e => name.has(e.s) && name.has(e.t))
      .map(e => `${e.l === "a" ? "att" : "support"}(${name.get(e.s)}, ${name.get(e.t)}).`),
  ];
  return { text: lines.join("\n") + "\n", ids, missing };
}

// ---------- worker

export type WorkerRequest =
  | { id: number; kind: "warmup" }
  | ({ id: number; content: string } & (
    | { kind: "ext"; sem: ExtSem }
    | { kind: "gradual"; sem: GradSem; params: GradParams; gamma: number; epsilon: number }
    // the runs of the comparison on the same graph (COMPARE_RUNS), each with its semantics and params
    // exact: the strengths at full precision (the grid searches), otherwise rounded to 3 decimals
    | { kind: "compare"; runs: { key: string; sem: GradSem; params: GradParams }[]; gamma: number; epsilon: number; exact?: boolean }));

export type WorkerResponse =
  | { id: number; status: "loading" | "running" }
  | { id: number; result: unknown }
  | { id: number; error: string };

export type SemStatus = "loading" | "running";

/** Error of the computations stopped by cancelSemantics. */
export const CANCELLED = "Computation cancelled.";

let worker: Worker | null = null;
let seq = 0;
// the computations sent to the worker and not answered yet (it runs them one at a time, in order): the reject of each
const jobs = new Map<number, (e: Error) => void>();

// the engine (Python + clingo + numpy, a WebAssembly heap that never shrinks) is released after IDLE_MS without
// computations; the next one loads it again from the browser cache in a couple of seconds
const IDLE_MS = 3 * 60_000;
let idleTimer = 0;
function releaseWhenIdle(): void {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (jobs.size) return;
    worker?.terminate();
    worker = null;
  }, IDLE_MS);
}

function getWorker(): Worker {
  worker ??= new Worker(new URL("./semantics.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

/**
 * Starts loading the engine ahead of a computation (the semantics menu was opened): the download happens while the
 * parameters are chosen. Released as usual if no computation follows.
 */
export function warmupSemantics(): void {
  getWorker().postMessage({ id: 0, kind: "warmup" } satisfies WorkerRequest);
  if (!jobs.size) releaseWhenIdle();
}

/**
 * Stops every computation sent and not answered yet (a semantics may take long): they fail with CANCELLED and the
 * engine is loaded again next time.
 */
export function cancelSemantics(): void {
  if (!jobs.size) return; // nothing running: the loaded engine is kept for the next computation
  worker?.terminate();
  worker = null;
  const pending = [...jobs.values()];
  jobs.clear();
  for (const reject of pending) reject(new Error(CANCELLED));
}

/**
 * Sends a request to the worker and waits for its answer. The worker answers in order, one at a time: a request sent
 * while another runs waits for it (the callers ignore the answers that no longer concern them).
 */
function request(make: (id: number) => WorkerRequest, onStatus: (st: SemStatus) => void): Promise<unknown> {
  clearTimeout(idleTimer);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const detach = () => {
      w.removeEventListener("message", on);
      w.removeEventListener("error", fail);
      jobs.delete(id);
    };
    const done = () => { detach(); releaseWhenIdle(); };
    // the worker failed (e.g. its code could not be downloaded): every computation waiting on it fails
    const fail = (e: ErrorEvent) => {
      done();
      if (worker === w) { w.terminate(); worker = null; }
      reject(new Error(e.message || "The engine failed."));
    };
    const on = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.id !== id) return;
      if ("status" in m) { onStatus(m.status); return; }
      done();
      if ("error" in m) reject(new Error(m.error));
      else resolve(m.result);
    };
    jobs.set(id, err => { detach(); reject(err); });
    w.addEventListener("message", on);
    w.addEventListener("error", fail);
    w.postMessage(make(id));
  });
}

/** Answer of the solver for a gradual semantics. */
interface GradualRaw {
  scores: Record<string, number | null>;
  iterations: number;
  converged: boolean;
}

/** Computes a semantics on the graph in use. */
export function computeSemantics(
  p: Paper, g: GraphIndex, col: string, scoreCols: string[], s: SemSettings, onStatus: (st: SemStatus) => void,
  meta: MetaScore = "fixed", aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
): Promise<SemResult> {
  const gradual = s.family === "gradual";
  const input = semanticsInput(p, g, col, scoreCols, gradual, meta, aspW);
  return request(id => (gradual
    ? { id, content: input.text, kind: "gradual", sem: s.grad, params: s.params, gamma: s.gamma, epsilon: s.epsilon }
    : { id, content: input.text, kind: "ext", sem: s.ext }), onStatus)
    .then(result => {
      const base = { settings: s, col, meta, aspects: aspW, missing: gradual ? input.missing : 0 };
      if (gradual) {
        const raw = result as GradualRaw;
        const strength: Record<string, number> = {};
        input.ids.forEach((nid, i) => { const v = raw.scores[`a${i}`]; if (v != null) strength[nid] = v; });
        return { ...base, strength, iterations: raw.iterations, converged: raw.converged };
      }
      const labelings = (result as string[]).map(row => {
        const lab: Record<string, Label> = {};
        for (const [, l, k] of row.matchAll(/\b(in|ou|un)\(a(\d+)\)/g)) {
          const nid = input.ids[Number(k)];
          // an argument can be both in (encoding, direct attacks) and ou (extended attacks): ou wins, whatever
          // the order of the atoms, as in the colours of argumentation-designer (in, then ou, then un)
          if (nid && !(lab[nid] && LABEL_RANK[lab[nid]] > LABEL_RANK[l as Label])) lab[nid] = l as Label;
        }
        return lab;
      });
      return { ...base, labelings };
    });
}

/** One run of the comparison (COMPARE_RUNS): its values, iterations and convergence. */
export interface CompareRow {
  /** key of the run in COMPARE_RUNS */
  key: string;
  sem: GradSem;
  /** params used by the run */
  params: GradParams;
  values: Record<string, number | null>;
  iterations: number;
  converged: boolean;
}

export interface CompareResult {
  settings: SemSettings;
  col: string;
  meta: MetaScore;
  aspects: AspectWeights;
  rows: CompareRow[];
  /** nodes without a score in col, sent with weight 0 */
  missing: number;
}

/**
 * The runs of the comparison (COMPARE_RUNS) on the graph in use, with the same weights, gamma and epsilon (each
 * semantics uses only the parameters it has, see usesParams / usesGamma): the Acceptance and, for each criterion, the
 * mean over the reviewers shown (the criterion of the meta-review when no reviewer is).
 */
export function compareSemantics(
  p: Paper, g: GraphIndex, col: string, scoreCols: string[], s: SemSettings,
  onStatus: (st: SemStatus) => void, meta: MetaScore = "fixed", aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
): Promise<CompareResult> {
  const input = semanticsInput(p, g, col, scoreCols, true, meta, aspW);
  const runs = COMPARE_RUNS.map(r => ({ key: r.key, sem: r.sem, params: r.params ?? s.params }));
  return request(id => ({ id, content: input.text, kind: "compare", runs, gamma: s.gamma, epsilon: s.epsilon }), onStatus)
    .then(result => {
      const raw = result as Record<string, GradualRaw>;
      const reviewers = Object.values(g.node).filter(n => n.kind === "asp" && n.thread !== "META");
      const rows = runs.map(r => {
        const strength: Record<string, number> = {};
        input.ids.forEach((nid, i) => { const v = raw[r.key].scores[`a${i}`]; if (v != null) strength[nid] = v; });
        const criterion = (a: string) => {
          const ids = reviewers.length ? reviewers.filter(n => n.crit === a).map(n => n.id) : [criterionId(META, a)];
          return ids.reduce((k, id) => k + (strength[id] ?? 0), 0) / ids.length;
        };
        return {
          ...r, iterations: raw[r.key].iterations, converged: raw[r.key].converged,
          values: { Acceptance: withMeans(g, strength).Acceptance ?? null, ...Object.fromEntries(ASPECTS.map(a => [a, criterion(a)])) } as Record<string, number | null>,
        };
      });
      return { settings: s, col, meta, aspects: aspW, rows, missing: input.missing };
    });
}

// ---------- colours: red (0) -> yellow (0.5) -> green (1)

const STOPS: [number, [number, number, number]][] = [
  [0, [0xc9, 0x30, 0x2c]],
  [0.25, [0xe8, 0x86, 0x3c]],
  [0.5, [0xf3, 0xd4, 0x5e]],
  [0.75, [0x8c, 0xc0, 0x63]],
  [1, [0x1a, 0x7f, 0x4b]],
];

const hex = (c: number[]) => `#${c.map(x => Math.round(x).toString(16).padStart(2, "0")).join("")}`;

function mix(v: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, v));
  for (let i = 1; i < STOPS.length; i++) {
    const [b, cb] = STOPS[i];
    if (x <= b) {
      const [a, ca] = STOPS[i - 1];
      const t = (x - a) / (b - a);
      return [0, 1, 2].map(k => ca[k] + (cb[k] - ca[k]) * t) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export interface SemColor { bg: string; border: string; ink: string }

const colorCache = new Map<number, SemColor>();

/** Fill, border and text colour of a node with value v in [0, 1] (quantised to 1/100 for the cache). */
export function semColor(v: number): SemColor {
  const k = Math.round(Math.min(1, Math.max(0, v)) * 100);
  let c = colorCache.get(k);
  if (!c) {
    const rgb = mix(k / 100);
    const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    c = { bg: hex(rgb), border: hex(rgb.map(x => x * 0.68)), ink: lum > 0.55 ? "#1d1d1d" : "#ffffff" };
    colorCache.set(k, c);
  }
  return c;
}

/** CSS gradient of the scale, for the legend. */
export const SEM_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([at, c]) => `${hex(c)} ${at * 100}%`).join(", ")})`;
