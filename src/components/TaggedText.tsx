import { memo, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { leaves, parseMarkdown, stripTags, type Block, type Inline, type Plain } from "../lib/markdown";
import { REL, aspectName, nodeId, shortScore } from "../lib/model";
import type { GraphIndex } from "../lib/types";

interface Props {
  text: string;
  tid: string;
  /** graph of the paper; components that are not nodes (threads outside the graph) are only highlighted */
  g: GraphIndex;
  score: (nid: string) => number | null;
  aspect: (nid: string) => string | null;
  /** click on an argument; absent: the arguments are not links */
  onOpen?: (nid: string) => void;
  /** what the click does, for the tooltip */
  openTo?: string;
  /** render the Markdown of the text (otherwise plain text with its line breaks) */
  markdown?: boolean;
}

interface Ctx {
  P: Plain;
  tid: string;
  g: GraphIndex;
  score: (nid: string) => number | null;
  aspect: (nid: string) => string | null;
  onOpen?: (nid: string) => void;
  openTo: string;
  /** first and last character of each component that is drawn on screen */
  first: Map<string, number>;
  last: Map<string, number>;
  key: { n: number };
}

/**
 * Text of a message with its argumentative components highlighted (in the colour of who writes, in two alternating tints) and linked to the graph.
 * With markdown, a component crossing paragraphs or list items is drawn as several pieces that highlight together.
 */
function TaggedText({ text, tid, g, score, aspect, onOpen, openTo = "open in the graph", markdown = true }: Props) {
  const parsed = useMemo(() => {
    const P = stripTags(text.trim());
    const blocks: Block[] | null = markdown ? parseMarkdown(P) : null;
    const first = new Map<string, number>(), last = new Map<string, number>();
    for (const r of blocks ? leaves(blocks) : [{ s: 0, e: P.text.length }]) {
      for (let i = r.s; i < r.e; i++) {
        const o = P.owner[i];
        if (!o) continue;
        if (!first.has(o)) first.set(o, i);
        last.set(o, i);
      }
    }
    return { P, blocks, first, last };
  }, [text, markdown]);
  // formulas are typeset once KaTeX is loaded (shown as raw text until then)
  useKatex(useMemo(() => !!parsed.blocks && hasMath(parsed.blocks), [parsed]));

  const ctx: Ctx = { ...parsed, tid, g, score, aspect, onOpen, openTo, key: { n: 0 } };
  // pieces of the same component light up together
  const hover = (e: MouseEvent<HTMLDivElement>, on: boolean) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>(".ac[data-ac]");
    if (!el) return;
    e.currentTarget.querySelectorAll(`.ac[data-ac="${el.dataset.ac}"]`).forEach(x => x.classList.toggle("hov", on));
  };
  return (
    <div className={markdown ? "text md" : "text plain"} onMouseOver={e => hover(e, true)} onMouseOut={e => hover(e, false)}>
      {parsed.blocks ? renderBlocks(parsed.blocks, ctx) : pieces(0, parsed.P.text.length, ctx)}
    </div>
  );
}

export default memo(TaggedText);

function renderBlocks(bs: Block[], c: Ctx, tight = false): ReactNode[] {
  return bs.map(b => {
    const k = c.key.n++;
    switch (b.t) {
      case "p": return tight ? <span key={k} className="li-p">{renderInlines(b.c, c)}</span> : <p key={k}>{renderInlines(b.c, c)}</p>;
      case "h": {
        const H = (`h${Math.min(b.level + 2, 6)}`) as "h3";
        return <H key={k} className="md-h">{renderInlines(b.c, c)}</H>;
      }
      case "quote": return <blockquote key={k}>{renderBlocks(b.c, c)}</blockquote>;
      case "list": {
        const items = b.items.map((it, j) => <li key={j}>{renderBlocks(it, c, b.tight)}</li>);
        return b.ordered ? <ol key={k} start={b.start}>{items}</ol> : <ul key={k}>{items}</ul>;
      }
      case "code": return (
        <pre key={k}><code>{b.lines.map((l, j) => <span key={j}>{j > 0 && "\n"}{pieces(l.s, l.e, c)}</span>)}</code></pre>
      );
      case "table": return (
        <div key={k} className="md-table">
          <table>
            <thead><tr>{b.head.map((cell, j) => <th key={j} style={{ textAlign: b.align[j] ?? undefined }}>{renderInlines(cell, c)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, j) => (
              <tr key={j}>{r.map((cell, x) => <td key={x} style={{ textAlign: b.align[x] ?? undefined }}>{renderInlines(cell, c)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      );
      case "hr": return <hr key={k} />;
    }
  });
}

function renderInlines(xs: Inline[], c: Ctx): ReactNode[] {
  return xs.map(x => {
    const k = c.key.n++;
    switch (x.t) {
      case "text": return <span key={k}>{pieces(x.s, x.e, c)}</span>;
      case "code": return <code key={k} className="md-code">{pieces(x.s, x.e, c)}</code>;
      case "math": {
        // typeset with KaTeX (as MathJax on OpenReview); inside one component it stays highlighted and clickable
        const html = tex(c.P.text.slice(x.s, x.e), x.display);
        const owners = new Set(c.P.owner.slice(x.s, x.e));
        if (html == null || owners.size > 1) {
          return <span key={k} className={`md-math raw${x.display ? " display" : ""}`}>{pieces(x.s, x.e, c)}</span>;
        }
        const el = <span className={`md-math${x.display ? " display" : ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
        const o = c.P.owner[x.s];
        return o ? <AcPiece key={k} ac={o} s={x.s} e={x.e} text="" c={c}>{el}</AcPiece> : <span key={k}>{el}</span>;
      }
      case "strong": return <strong key={k}>{renderInlines(x.c, c)}</strong>;
      case "em": return <em key={k}>{renderInlines(x.c, c)}</em>;
      case "del": return <del key={k}>{renderInlines(x.c, c)}</del>;
      case "link": return (
        <a key={k} href={x.href} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>{renderInlines(x.c, c)}</a>
      );
      case "br": return <br key={k} />;
    }
  });
}

/** A range of the bare text, split where the owning component (or the leakage) changes. */
function pieces(s: number, e: number, c: Ctx): ReactNode[] {
  const out: ReactNode[] = [];
  const L = c.P.leak;
  let i = s;
  while (i < e) {
    const o = c.P.owner[i], lk = L?.[i] ?? null;
    let j = i + 1;
    while (j < e && c.P.owner[j] === o && (L?.[j] ?? null) === lk) j++;
    const str = c.P.text.slice(i, j);
    const k = c.key.n++;
    const body = lk ? <LeakPiece lk={lk} text={str} c={c} first={L![i - 1] !== lk} /> : null;
    out.push(o ? <AcPiece key={k} ac={o} s={i} e={j} text={str} c={c}>{body ?? undefined}</AcPiece>
      : body ? <span key={k} className="non-arg">{body}</span> : <span key={k} className="non-arg">{str}</span>);
    i = j;
  }
  return out;
}

/** A piece of a leakage of the meta-review (the area chair's decision): linked to its node. */
function LeakPiece({ lk, text, c, first }: { lk: string; text: string; c: Ctx; first: boolean }) {
  const nid = nodeId(c.tid, lk);
  const n = c.g.node[nid];
  const pol = n?.leak?.polarity;
  const rel = n ? (c.g.out[nid] ?? []).map(x => `→ ${REL[x.l][0]} ${c.g.node[x.t].label}`) : [];
  const title = n
    ? `${n.label} · leakage${pol ? ` (${pol})` : ""} · weight ${n.leak?.weight ?? 1}\n${rel.length ? rel.join("\n") + (c.onOpen ? `\n(click: ${c.openTo})` : "") : "no relation"}`
    : `${lk} · leakage · not in the graph`;
  return (
    <span className={`leak${pol ? ` leak-${pol}` : ""}${n ? ` linked${c.onOpen ? "" : " still"}` : ""}`} data-nid={n ? nid : undefined} title={title}
      onClick={n && c.onOpen ? ev => { ev.stopPropagation(); if (!getSelection()?.toString()) c.onOpen?.(nid); } : undefined}>
      {first && <span className="leak-id">{lk}</span>}{text}
    </span>
  );
}

// the ES module of KaTeX has only a default export, while its types declare the functions as named exports
type Katex = Pick<typeof import("katex"), "renderToString">;
let katexLib: Katex | null = null;
let katexLoad: Promise<Katex> | null = null;

/**
 * KaTeX and its stylesheet (fonts included) are downloaded only when a text with formulas is shown: most papers have
 * none, and the library is most of the weight of the start-up code. A failed download is tried again next time.
 */
function loadKatex(): Promise<Katex> {
  katexLoad ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")])
    .then(([m]) => (katexLib = (m as unknown as { default: Katex }).default))
    .catch(err => { katexLoad = null; throw err; });
  return katexLoad;
}

/** Loads KaTeX when needed and re-renders the text once it is there. */
function useKatex(needed: boolean): void {
  const [, setReady] = useState(!!katexLib);
  useEffect(() => {
    if (!needed || katexLib) return;
    let live = true;
    loadKatex().then(() => { if (live) setReady(true); }, () => { /* formulas stay as raw text */ });
    return () => { live = false; };
  }, [needed]);
}

const hasMath = (bs: Block[]): boolean => leaves(bs).some(r => "t" in r && r.t === "math");

// formulas typeset by KaTeX, shared by every paper: bounded, the oldest entries are dropped first (insertion order)
const texCache = new Map<string, string | null>();
const TEX_CACHE_MAX = 500;
function tex(src: string, display: boolean): string | null {
  if (!katexLib) return null; // not loaded yet: raw text for now, typeset at the next render
  const katex = katexLib;
  const key = `${display ? "D" : "I"}${src}`;
  if (!texCache.has(key)) {
    let html: string | null;
    try {
      html = katex.renderToString(src, { displayMode: display, throwOnError: true, output: "html", strict: "ignore" });
    } catch {
      html = null;
    }
    if (texCache.size >= TEX_CACHE_MAX) texCache.delete(texCache.keys().next().value!);
    texCache.set(key, html);
  }
  return texCache.get(key)!;
}

function AcPiece({ ac, s, e, text, c, children }: { ac: string; s: number; e: number; text: string; c: Ctx; children?: ReactNode }) {
  const nid = nodeId(c.tid, ac);
  const n = c.g.node[nid];
  // the colour says whose argument it is, as everywhere on the site; two tints of it tell neighbours apart
  const tint = `${Number(ac.slice(2)) % 2 ? "a" : "b"}${n ? ` by-${n.kind}` : ""}`;
  const isFirst = c.first.get(ac) === s;
  const isLast = (c.last.get(ac) ?? -1) >= s && (c.last.get(ac) ?? -1) < e;
  if (!n) {
    return (
      <span className={`ac ${tint}`} data-ac={ac} title={`${ac} · not in the graph`}>
        {isFirst && <span className="ac-id">{ac}</span>}{children ?? text}
      </span>
    );
  }
  const out = c.g.out[nid] ?? [], inc = c.g.inc[nid] ?? [];
  const rel = [
    ...out.map(x => `→ ${REL[x.l][0]} ${c.g.node[x.t].label}`),
    ...inc.map(x => `← ${REL[x.l][1]} ${c.g.node[x.s].label}`),
  ];
  const a = c.aspect(nid);
  const title = `${n.label} · ${n.who}${a ? ` · ${aspectName(a)}` : ""}\n${rel.length ? rel.join("\n") + (c.onOpen ? `\n(click: ${c.openTo})` : "") : "no relation"}`;
  const v = isLast ? c.score(nid) : null;
  return (
    <span className={`ac ${tint} linked${c.onOpen ? "" : " still"}${rel.length ? "" : " lonely"}`} data-nid={nid} data-ac={ac} title={title}
      onClick={() => { if (!getSelection()?.toString()) c.onOpen?.(nid); }}>
      {isFirst && <span className="ac-id">{n.label}</span>}
      {children ?? text}
      {v != null && <span className="sdot">{shortScore(v)}</span>}
      {isLast && a && <span className={`aspect-chip inline x-${a}`}>{aspectName(a)}</span>}
    </span>
  );
}
