// Data of the site: public/data/<year>/index.json (list of the papers) and p/<paper id>.bin (one paper, gzipped JSON;
// ".bin" so that no server declares a Content-Encoding for it).
import { validateData } from "./model";
import type { Decision, Paper } from "./types";
import type { Year } from "./route";

export interface PaperEntry {
  id: string; title: string; area: string; keywords: string[]; tldr: string; abstract: string; decision: Decision;
  ratings: (number | null)[]; messages: number; args: number; relations: number;
}
export interface VenueIndex { venue: string; score_cols: string[]; papers: PaperEntry[] }

const url = (path: string) => `${import.meta.env.BASE_URL}data/${path}`;
async function get(path: string): Promise<Response> {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(r.status === 404 ? "Not found in this edition." : `The server answered ${r.status}.`);
  return r;
}

/** One request per key; a failed one is forgotten, so that it can be tried again. */
function cached<T>(load: (key: string) => Promise<T>, max: number) {
  const m = new Map<string, Promise<T>>();
  return (key: string): Promise<T> => {
    let p = m.get(key);
    if (!p) {
      p = load(key);
      m.set(key, p);
      p.catch(() => m.delete(key));
      if (m.size > max) m.delete(m.keys().next().value!);
    }
    return p;
  };
}

const indexOf = cached<VenueIndex>(async y => (await get(`${y}/index.json`)).json() as Promise<VenueIndex>, 3);
export const loadIndex = (y: Year) => indexOf(y);

const paperOf = cached<Paper>(async key => {
  const buf = await (await get(`${key}.bin`)).arrayBuffer();
  const b = new Uint8Array(buf);
  const text = b[0] === 0x1f && b[1] === 0x8b
    ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : new TextDecoder().decode(b);
  const d = validateData({ papers: [JSON.parse(text)], score_cols: ["argument"] }, "paper");
  if (!d.papers.length) throw new Error(d.errors[0] ?? "This paper could not be read.");
  return { ...d.papers[0], year: key.slice(0, 4) };
}, 12);
export const loadPaper = (y: Year, id: string) => paperOf(`${y}/p/${encodeURIComponent(id)}`);

export const mean = (v: (number | null)[]): number | null => {
  const x = v.filter((n): n is number => n != null);
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
};

/** Lower case without accents. */
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Terms of a query: words, or "phrases in quotes". */
export const terms = (q: string): string[] =>
  [...fold(q).matchAll(/"([^"]+)"|([^\s"]+)/g)].map(m => (m[1] ?? m[2]).trim()).filter(Boolean);

const hay = new WeakMap<PaperEntry, [string, string, string]>();
/** 0 all the terms in the title, 1 in title / topic / keywords / id, 2 also in TL;DR and abstract, null no match. */
export function matchRank(p: PaperEntry, ts: string[]): number | null {
  let h = hay.get(p);
  if (!h) {
    const t = fold(p.title), k = `${t} ${fold(p.area)} ${fold(p.keywords.join(" "))} ${p.id.toLowerCase()}`;
    hay.set(p, h = [t, k, `${k} ${fold(p.tldr)} ${fold(p.abstract)}`]);
  }
  const i = h.findIndex(s => ts.every(t => s.includes(t)));
  return i < 0 ? null : i;
}
