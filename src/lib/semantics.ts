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
export const PARAMS_LABEL: Record<GradParams, string> = { sum: "Σ", max: "δsum", deltamax: "δmax", deltasum: "δsum" };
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
  col: string;
  meta: MetaScore;
  aspects: AspectWeights;
  strength?: Record<string, number>;
  iterations?: number;
  converged?: boolean;
  labelings?: Record<string, Label>[];
  missing: number;
}

export const LABEL_VALUE: Record<Label, number> = { in: 1, un: 0.5, ou: 0 };
export const LABEL_NAME: Record<Label, string> = { in: "IN", un: "UNDEC", ou: "OUT" };
const LABEL_RANK: Record<Label, number> = { in: 0, ou: 1, un: 2 };

export function semanticsInput(
  p: Paper, g: GraphIndex, col: string, scoreCols: string[], weighted: boolean, meta: MetaScore = "fixed",
  aspW: AspectWeights = DEFAULT_ASPECT_WEIGHTS,
) {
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

export type WorkerRequest =
  | { id: number; kind: "warmup" }
  | ({ id: number; content: string } & (
    | { kind: "ext"; sem: ExtSem }
    | { kind: "gradual"; sem: GradSem; params: GradParams; gamma: number; epsilon: number }
    | { kind: "compare"; runs: { key: string; sem: GradSem; params: GradParams }[]; gamma: number; epsilon: number; exact?: boolean }));

export type WorkerResponse =
  | { id: number; status: "loading" | "running" }
  | { id: number; result: unknown }
  | { id: number; error: string };

export type SemStatus = "loading" | "running";

export const CANCELLED = "Computation cancelled.";

let worker: Worker | null = null;
let seq = 0;
const jobs = new Map<number, (e: Error) => void>();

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

export function warmupSemantics(): void {
  getWorker().postMessage({ id: 0, kind: "warmup" } satisfies WorkerRequest);
  if (!jobs.size) releaseWhenIdle();
}

export function cancelSemantics(): void {
  if (!jobs.size) return;
  worker?.terminate();
  worker = null;
  const pending = [...jobs.values()];
  jobs.clear();
  for (const reject of pending) reject(new Error(CANCELLED));
}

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

interface GradualRaw {
  scores: Record<string, number | null>;
  iterations: number;
  converged: boolean;
}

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
          if (nid && !(lab[nid] && LABEL_RANK[lab[nid]] > LABEL_RANK[l as Label])) lab[nid] = l as Label;
        }
        return lab;
      });
      return { ...base, labelings };
    });
}

export interface CompareRow {
  key: string;
  sem: GradSem;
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
  missing: number;
}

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

export const SEM_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([at, c]) => `${hex(c)} ${at * 100}%`).join(", ")})`;
