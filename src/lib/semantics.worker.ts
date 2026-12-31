/// <reference lib="webworker" />
import solver from "./argsem/solver.py?raw";
import complete from "./argsem/sem/complete.dl?raw";
import grounded from "./argsem/sem/grounded.dl?raw";
import preferred from "./argsem/sem/preferred.dl?raw";
import stable from "./argsem/sem/stable.dl?raw";
import type { ExtSem, WorkerRequest, WorkerResponse } from "./semantics";

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/";
const ENCODINGS: Record<ExtSem, string> = { grounded, complete, preferred, stable };

interface Py {
  loadPackage: (names: string[]) => Promise<unknown>;
  runPython: (code: string) => unknown;
  globals: { get: (name: string) => (...args: unknown[]) => string };
}

let ready: Promise<Py> | null = null;
let loaded = false;

const start = (): Promise<Py> => (ready ??= boot()
  .then(py => { loaded = true; return py; })
  .catch(err => { ready = null; throw err; }));

const post = (msg: WorkerResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

async function boot(): Promise<Py> {
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const py: Py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(["clingo", "numpy"]);
  py.runPython(solver);
  return py;
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  if (req.kind === "warmup") { start().catch(() => {}); return; }
  try {
    if (!loaded) post({ id: req.id, status: "loading" });
    const py = await start();
    post({ id: req.id, status: "running" });
    let result: unknown;
    if (req.kind === "ext") {
      result = JSON.parse(py.globals.get("run_ext")(req.content, ENCODINGS[req.sem]));
    } else {
      const r = req;
      const gradual = (sem: string, params: string) =>
        JSON.parse(py.globals.get("run_gradual")(r.content, sem, params, r.gamma, r.epsilon, r.kind === "compare" && !!r.exact));
      result = r.kind === "gradual" ? gradual(r.sem, r.params) : Object.fromEntries(r.runs.map(x => [x.key, gradual(x.sem, x.params)]));
    }
    post({ id: req.id, result });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).trim().split("\n").pop() ?? String(err);
    post({ id: req.id, error: msg });
  }
};
