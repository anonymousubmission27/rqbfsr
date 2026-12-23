// Markdown aware of the <ACi> tags of the argumentative components.
//
// The tags are removed first: `plain` is the bare text and owner[i] the component ("AC3") that character i belongs
// to, or null. Markdown is then parsed on the bare text into blocks and inlines whose leaves are ranges [s, e) of
// it, so a component can cross paragraphs, list items or emphasis: the renderer splits every leaf where the owner
// changes and wraps each piece of a component in its own highlighted span.
// Supported: paragraphs (single newlines kept as line breaks), headings, block quotes, ordered / bullet lists
// (nested), fenced code, tables, rules; inline code, **bold**, *italic*, ~~strike~~, links, bare URLs, $math$.


export interface Plain {
  text: string;
  owner: (string | null)[];
  /** leakage of every character (meta-review only), absent without leakages */
  leak?: (string | null)[];
}

export interface Range {
  s: number;
  e: number;
}

export type Inline =
  | { t: "text"; s: number; e: number }
  | { t: "code"; s: number; e: number }
  | { t: "math"; s: number; e: number; display: boolean }
  | { t: "strong" | "em" | "del"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] }
  | { t: "br" };

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: number; c: Inline[] }
  | { t: "quote"; c: Block[] }
  | { t: "list"; ordered: boolean; start: number; tight: boolean; items: Block[][] }
  | { t: "code"; lines: Range[] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][]; align: ("left" | "center" | "right" | null)[] }
  | { t: "hr" };

/**
 * Tagged text -> bare text and owner of every character. Leakage tags <LKk>...</LKk> (meta-review, see metaTaggedText)
 * may sit inside or across the components: leak[i] is the leakage ("L2") that character i belongs to, or null.
 */
export function stripTags(tagged: string): Plain {
  let text = "";
  const owner: (string | null)[] = [], leak: (string | null)[] = [];
  const re = /<(\/?)(AC\d+|LK\d+)>/g;
  let m: RegExpExecArray | null;
  let pos = 0, ac: string | null = null, lk: string | null = null;
  const push = (s: string) => {
    text += s;
    for (let i = 0; i < s.length; i++) { owner.push(ac); leak.push(lk); }
  };
  while ((m = re.exec(tagged))) {
    push(tagged.slice(pos, m.index));
    pos = re.lastIndex;
    const isLeak = m[2].startsWith("LK");
    if (!m[1]) {
      if (isLeak) lk = `L${m[2].slice(2)}`; else ac = m[2];
    } else if (isLeak) {
      if (lk === `L${m[2].slice(2)}`) lk = null;
    } else if (ac === m[2]) ac = null;
  }
  push(tagged.slice(pos));
  return leak.some(x => x) ? { text, owner, leak } : { text, owner };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEAD = /^ {0,3}(#{1,6})[ \t]+/;
const HR = /^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const LIST = /^([ \t]*)([-*+•]|\d{1,9}[.)])([ \t]+)(?=\S)/;
const TABLE_SEP = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/;

const blank = (t: string) => t.trim() === "";
const indentOf = (t: string) => (/^[ \t]*/.exec(t)![0].replace(/\t/g, "  ").length);

export function parseMarkdown(P: Plain): Block[] {
  const lines: Range[] = [];
  let s = 0;
  for (let i = 0; i <= P.text.length; i++) {
    if (i === P.text.length || P.text[i] === "\n") {
      lines.push({ s, e: i });
      s = i + 1;
    }
  }
  return blocks(P, lines);
}

function blocks(P: Plain, lines: Range[]): Block[] {
  const T = (l: Range) => P.text.slice(l.s, l.e);
  const startsBlock = (t: string) => FENCE.test(t) || HEAD.test(t) || QUOTE.test(t) || HR.test(t) || LIST.test(t);
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i], t = T(l);
    if (blank(t)) { i++; continue; }

    const fence = FENCE.exec(t);
    if (fence) {
      const mark = fence[1][0];
      const code: Range[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}\\${mark}{3,}\\s*$`).test(T(lines[i]))) code.push(lines[i++]);
      i++;
      out.push({ t: "code", lines: code });
      continue;
    }
    if (HR.test(t)) { out.push({ t: "hr" }); i++; continue; }
    const head = HEAD.exec(t);
    if (head) {
      const trail = /[ \t]+#*[ \t]*$|[ \t]*$/.exec(t)!;
      out.push({ t: "h", level: head[1].length, c: inlines(P, l.s + head[0].length, Math.max(l.s + head[0].length, l.s + trail.index)) });
      i++;
      continue;
    }
    if (QUOTE.test(t)) {
      const inner: Range[] = [];
      while (i < lines.length && !blank(T(lines[i])) && (QUOTE.test(T(lines[i])) || inner.length)) {
        const q = QUOTE.exec(T(lines[i]));
        if (!q && startsBlock(T(lines[i]))) break;
        inner.push({ s: lines[i].s + (q ? q[0].length : 0), e: lines[i].e });
        i++;
      }
      out.push({ t: "quote", c: blocks(P, inner) });
      continue;
    }
    if (t.includes("|") && i + 1 < lines.length && TABLE_SEP.test(T(lines[i + 1]))) {
      const cells = (r: Range) => splitRow(P, r).map(c => inlines(P, c.s, c.e));
      const align = splitRow(P, lines[i + 1]).map(c => {
        const x = P.text.slice(c.s, c.e).trim();
        return x.startsWith(":") && x.endsWith(":") ? "center" : x.endsWith(":") ? "right" : x.startsWith(":") ? "left" : null;
      });
      const head = cells(l);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && !blank(T(lines[i])) && T(lines[i]).includes("|")) rows.push(cells(lines[i++]));
      out.push({ t: "table", head, rows, align });
      continue;
    }
    if (LIST.test(t)) {
      i = list(P, lines, i, out);
      continue;
    }
    // paragraph: until a blank line or the start of another block
    const para: Range[] = [l];
    i++;
    while (i < lines.length && !blank(T(lines[i])) && !startsBlock(T(lines[i]))) para.push(lines[i++]);
    out.push({ t: "p", c: joinLines(P, para) });
  }
  return out;
}

function list(P: Plain, lines: Range[], i: number, out: Block[]): number {
  const T = (l: Range) => P.text.slice(l.s, l.e);
  const first = LIST.exec(T(lines[i]))!;
  const indent = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items: Range[][] = [];
  let col = first[0].length, tight = true, sawBlank = false;
  while (i < lines.length) {
    const l = lines[i], t = T(l);
    if (blank(t)) {
      // a blank line ends the list unless the next line is another item or an indented continuation
      let j = i + 1;
      while (j < lines.length && blank(T(lines[j]))) j++;
      if (j >= lines.length) break;
      const nt = T(lines[j]), nm = LIST.exec(nt);
      const sameItem = nm && indentOf(nm[1]) <= indent + 1 && /\d/.test(nm[2]) === ordered;
      if (!sameItem && indentOf(nt) < Math.min(col, indent + 2)) break;
      sawBlank = true;
      items[items.length - 1].push(l);
      i++;
      continue;
    }
    const m = LIST.exec(t);
    if (m && indentOf(m[1]) <= indent + 1) {
      if (/\d/.test(m[2]) !== ordered) break;
      if (sawBlank) tight = false;
      sawBlank = false;
      col = m[0].length;
      items.push([{ s: l.s + m[0].length, e: l.e }]);
      i++;
      continue;
    }
    const ind = indentOf(t);
    if (ind >= Math.min(col, indent + 2)) {
      // continuation or nested block: drop the indentation of the item content
      let k = 0, w = 0;
      while (k < t.length && w < col && (t[k] === " " || t[k] === "\t")) { w += t[k] === "\t" ? 2 : 1; k++; }
      items[items.length - 1].push({ s: l.s + k, e: l.e });
      i++;
      continue;
    }
    if (!sawBlank && !HEAD.test(t) && !QUOTE.test(t) && !FENCE.test(t) && !HR.test(t)) {
      items[items.length - 1].push(l); // lazy continuation of the item paragraph
      i++;
      continue;
    }
    break;
  }
  out.push({ t: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, tight, items: items.map(it => blocks(P, it)) });
  return i;
}

function joinLines(P: Plain, lines: Range[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((l, k) => {
    if (k > 0) out.push({ t: "br" });
    let e = l.e;
    while (e > l.s && /\s/.test(P.text[e - 1])) e--;
    let s = l.s;
    if (k > 0) while (s < e && /[ \t]/.test(P.text[s])) s++;
    out.push(...inlines(P, s, e));
  });
  return out;
}

function splitRow(P: Plain, r: Range): Range[] {
  const cells: Range[] = [];
  let s = r.s, e = r.e;
  while (s < e && /\s/.test(P.text[s])) s++;
  while (e > s && /\s/.test(P.text[e - 1])) e--;
  if (P.text[s] === "|") s++;
  if (e > s && P.text[e - 1] === "|" && P.text[e - 2] !== "\\") e--;
  let start = s;
  for (let i = s; i <= e; i++) {
    if (i === e || (P.text[i] === "|" && P.text[i - 1] !== "\\")) {
      let a = start, b = i;
      while (a < b && /\s/.test(P.text[a])) a++;
      while (b > a && /\s/.test(P.text[b - 1])) b--;
      cells.push({ s: a, e: b });
      start = i + 1;
    }
  }
  return cells;
}

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|$~>]/;
const URL_RE = /^https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]/;

function inlines(P: Plain, s: number, e: number): Inline[] {
  const T = P.text;
  const out: Inline[] = [];
  let buf = s, i = s;
  const flush = (to: number) => { if (to > buf) out.push({ t: "text", s: buf, e: to }); };
  const find = (needle: string, from: number, ok: (j: number) => boolean = () => true) => {
    for (let j = T.indexOf(needle, from); j !== -1 && j + needle.length <= e; j = T.indexOf(needle, j + 1)) if (ok(j)) return j;
    return -1;
  };
  while (i < e) {
    const c = T[i];
    if (c === "\\" && (T[i + 1] === "(" || T[i + 1] === "[")) {
      const close = T[i + 1] === "(" ? "\\)" : "\\]";
      const j = find(close, i + 2, j => j > i + 2);
      if (j !== -1) {
        flush(i);
        out.push({ t: "math", s: i + 2, e: j, display: T[i + 1] === "[" });
        i = buf = j + 2;
        continue;
      }
    }
    if (c === "\\" && i + 1 < e && ESCAPABLE.test(T[i + 1])) {
      flush(i);
      buf = i + 1;
      i += 2;
      continue;
    }
    if (c === "`") {
      let n = 1;
      while (T[i + n] === "`") n++;
      const fence = "`".repeat(n);
      const j = find(fence, i + n, j => T[j + n] !== "`");
      if (j !== -1) {
        flush(i);
        out.push({ t: "code", s: i + n, e: j });
        i = buf = j + n;
        continue;
      }
      i += n;
      continue;
    }
    if (c === "$") {
      const d = T[i + 1] === "$" ? 2 : 1;
      const j = d === 2 ? find("$$", i + 2, j => j > i + 2)
        : /\s/.test(T[i + 1] ?? " ") ? -1
        : find("$", i + 1, j => j > i + 1 && !/\s/.test(T[j - 1]) && !/\d/.test(T[j + 1] ?? "") && T[j - 1] !== "\\");
      if (j !== -1) {
        flush(i);
        out.push({ t: "math", s: i + d, e: j, display: d === 2 });
        i = buf = j + d;
        continue;
      }
      i += d;
      continue;
    }
    if (c === "~" && T[i + 1] === "~") {
      const j = find("~~", i + 2, j => j > i + 2);
      if (j !== -1) {
        flush(i);
        out.push({ t: "del", c: inlines(P, i + 2, j) });
        i = buf = j + 2;
        continue;
      }
    }
    if (c === "*" || c === "_") {
      const intraword = c === "_" && i > s && /\w/.test(T[i - 1]);
      if (!intraword) {
        if (T[i + 1] === c && !/\s/.test(T[i + 2] ?? " ")) {
          const j = find(c + c, i + 2, j => j > i + 2 && !/\s/.test(T[j - 1]) && (c === "*" || !/\w/.test(T[j + 2] ?? "")));
          if (j !== -1) {
            flush(i);
            out.push({ t: "strong", c: inlines(P, i + 2, j) });
            i = buf = j + 2;
            continue;
          }
        } else if (T[i + 1] !== c && !/\s/.test(T[i + 1] ?? " ")) {
          const j = find(c, i + 1, j => !/\s/.test(T[j - 1]) && T[j + 1] !== c && T[j - 1] !== c
            && (c === "*" || !/\w/.test(T[j + 1] ?? "")));
          if (j !== -1) {
            flush(i);
            out.push({ t: "em", c: inlines(P, i + 1, j) });
            i = buf = j + 1;
            continue;
          }
        }
      }
      let n = 1;
      while (T[i + n] === c) n++;
      i += n;
      continue;
    }
    if (c === "[") {
      const j = find("]", i + 1);
      if (j !== -1 && T[j + 1] === "(") {
        const k = find(")", j + 2);
        const href = k !== -1 ? T.slice(j + 2, k).trim().split(/\s+/)[0] : "";
        if (k !== -1 && /^(https?:|mailto:|#|\/)/.test(href)) {
          flush(i);
          out.push({ t: "link", href, c: inlines(P, i + 1, j) });
          i = buf = k + 1;
          continue;
        }
      }
    }
    if (c === "<") {
      const m = /^<(https?:\/\/[^>\s]+)>/.exec(T.slice(i, e));
      if (m) {
        flush(i);
        out.push({ t: "link", href: m[1], c: [{ t: "text", s: i + 1, e: i + 1 + m[1].length }] });
        i = buf = i + m[0].length;
        continue;
      }
    }
    if (c === "h" && (i === s || /[\s(]/.test(T[i - 1]))) {
      const m = URL_RE.exec(T.slice(i, e));
      if (m) {
        flush(i);
        out.push({ t: "link", href: m[0], c: [{ t: "text", s: i, e: i + m[0].length }] });
        i = buf = i + m[0].length;
        continue;
      }
    }
    i++;
  }
  flush(e);
  return out;
}

/** The text ranges in reading order (used to find where each component starts and ends on screen). */
export function leaves(bs: Block[]): Range[] {
  const out: Range[] = [];
  const inl = (xs: Inline[]) => xs.forEach(x => {
    if (x.t === "text" || x.t === "code" || x.t === "math") out.push(x);
    else if (x.t !== "br") inl(x.c);
  });
  const blk = (xs: Block[]) => xs.forEach(b => {
    if (b.t === "p" || b.t === "h") inl(b.c);
    else if (b.t === "quote") blk(b.c);
    else if (b.t === "list") b.items.forEach(blk);
    else if (b.t === "code") out.push(...b.lines);
    else if (b.t === "table") { b.head.forEach(inl); b.rows.forEach(r => r.forEach(inl)); }
  });
  blk(bs);
  return out;
}

/**
 * Splits a review or meta-review text into its fields ("Summary:", "Strengths:", ...): a line "Title:" at the start
 * of the text or after a blank line, outside any component. Text before the first field has label null.
 */
export function splitFields(tagged: string): { label: string | null; text: string }[] {
  // at most five words, so that a sentence ending with ":" ("The main concerns include:") is not a field
  const re = /(^|\n[ \t]*\n)([A-Z][A-Za-z0-9/&'()-]*(?: [A-Za-z0-9/&'()-]+){0,4}):[ \t]*\n/g;
  const cuts: { at: number; body: number; label: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagged))) {
    const at = m.index + m[1].length;
    const before = tagged.slice(0, at);
    const open = (before.match(/<AC\d+>/g) ?? []).length, close = (before.match(/<\/AC\d+>/g) ?? []).length;
    const lOpen = (before.match(/<LK\d+>/g) ?? []).length, lClose = (before.match(/<\/LK\d+>/g) ?? []).length;
    if (open === close && lOpen === lClose) cuts.push({ at, body: m.index + m[0].length, label: m[2].trim() });
  }
  if (!cuts.length) return [{ label: null, text: tagged }];
  const out: { label: string | null; text: string }[] = [];
  if (tagged.slice(0, cuts[0].at).trim()) out.push({ label: null, text: tagged.slice(0, cuts[0].at) });
  cuts.forEach((c, k) => out.push({ label: c.label, text: tagged.slice(c.body, k + 1 < cuts.length ? cuts[k + 1].at : undefined) }));
  return out;
}
