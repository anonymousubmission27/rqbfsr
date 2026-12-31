export interface Pt { x: number; y: number }
export interface Dots { data: Float32Array; count: number; height: number }
export const STRIDE = 8;

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
};

const REV = "#a9d2ff", AUTH = "#ffb547";
const BODY = Array.from({ length: 41 }, (_, i) => { const t = Math.PI * i / 40; return [2.7 * Math.cos(t), 3 - 2.65 * Math.sin(t) ** 0.8]; });

function person(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, bg: string, extra: "glasses" | "tie" | null) {
  g.save(); g.translate(x, y - 3 * s); g.scale(s, s); g.lineJoin = "round";
  const shape = () => { g.beginPath(); BODY.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.closePath(); g.moveTo(1.6, -1.6); g.arc(0, -1.6, 1.6, 0, 7); };
  shape(); g.strokeStyle = bg; g.lineWidth = 1.3; g.stroke(); g.fillStyle = color; g.fill();
  g.strokeStyle = g.fillStyle = bg;
  if (extra === "glasses") { g.lineWidth = 0.24; for (const c of [-0.68, 0.68]) { g.beginPath(); g.arc(c, -1.7, 0.5, 0, 7); g.stroke(); } }
  if (extra === "tie") { g.beginPath(); [[-0.45, 0.25], [0.45, 0.25], [0.18, 0.8], [0.5, 2.1], [0, 2.7], [-0.5, 2.1], [-0.18, 0.8]].forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.fill(); }
  g.restore();
}
function authors(g: CanvasRenderingContext2D, x: number, y: number, s: number, bg: string) {
  person(g, x + 1.5 * s, y - 0.5 * s, s * 0.86, "#d99432", bg, null); person(g, x - 1.1 * s, y, s * 0.86, AUTH, bg, null);
}

const QUOTES: { who: "rev" | "auth"; y: number; text: string; reply?: "a" | "s" }[] = [
  { who: "rev", y: 0.24, text: "\u2026the main algorithm is only shown in the appendix\u2026" },
  { who: "auth", y: 0.62, text: "We have made Algorithm 1 [\u2026] more comprehensive, and moved it into the main body", reply: "a" },
  { who: "rev", y: 1.02, text: "\u2026it would be nice to have a comparison with their method\u2026" },
  { who: "auth", y: 1.4, text: "Our method significantly outperforms NLOT in each experiment.", reply: "a" },
  { who: "rev", y: 1.8, text: "I am changing my score from {-2.\u00a0Reject, not good enough-} to {+8,\u00a0Accept (poster)+}.", reply: "s" },
];
const RED = [255, 116, 106], GREEN = [92, 226, 154], SPAN = 3.62;

export interface Graph { sizes: number[]; links: { from: [number, number]; to: [number, number]; label: "s" | "a" }[] }
export interface Home { curve: Pt[]; stops: Pt[]; mid: number }

export function buildDescent(W: number, H: number, home: Home, graph: Graph, bg: string, font: string): Dots {
  const S = Math.round(H * SPAN), base = S - H, rand = rng(7), cv = document.createElement("canvas");
  cv.width = W; cv.height = S;
  const g = cv.getContext("2d", { willReadFrequently: true })!, u = Math.min(1.25, Math.max(0.42, Math.min(W / 1440, H / 800)));
  g.fillStyle = bg; g.fillRect(0, 0, W, S);
  const tint = (v: number) => `color-mix(in srgb, #fff ${Math.round(v * 100)}%, ${bg})`;
  const out: number[] = [];
  const put = (x: number, y: number, c: ArrayLike<number>, size: number, kind: number) => out.push(x, y, c[0] / 255, c[1] / 255, c[2] / 255, size, rand(), kind);

  const pages: Pt[] = [], dx = 150 * u, dy = 74 * u, floor = base - 0.62 * H;
  for (let y = -40; y < floor + 60; y += dy) for (let x = -60; x < W + 90; x += dx) pages.push({ x: x + (rand() - 0.5) * dx, y: y + (rand() - 0.5) * dy });
  pages.sort((a, b) => a.y - b.y);
  for (const { x, y } of pages) {
    const fade = 1 - smooth(floor - 0.45 * H, floor, y), v = (0.13 + 0.42 * smooth(0.42, 0.62, noise(x / (380 * u) + 3.1, y / (330 * u) + 1.7))) * fade;
    if (v < 0.02 || rand() > 0.25 + fade) continue;
    const w = (200 + rand() * 70) * u, h = w * (0.8 + rand() * 0.3), pitch = 19 * u;
    g.save(); g.translate(x, y); g.rotate((rand() - 0.5) * 1.1);
    g.strokeStyle = bg; g.lineWidth = 8 * u; g.fillStyle = tint(v); g.beginPath(); g.rect(-w / 2, -h / 2, w, h); g.stroke(); g.fill();
    g.fillStyle = bg;
    for (let yy = -h / 2 + pitch; yy < h / 2 - pitch * 0.7; yy += pitch) g.fillRect(-w / 2 + 16 * u, yy - 3.5 * u, (w - 32 * u) * (0.5 + rand() * 0.5), 7 * u);
    g.restore();
  }

  const size = 46 * u, pad = 34 * u, cardW = Math.min(W * 0.54, 780 * u), boxes: { a: number; b: number; c: number; d: number }[] = [];
  g.font = `700 ${size}px ${font}`; g.textBaseline = "middle";
  const cards = QUOTES.map(q => {
    let mark = "";
    const words = q.text.split(" ").map(w => {
      if (w.startsWith("{")) { mark = w[1]; w = w.slice(2); }
      const tone = mark, end = w.search(/[-+]\}/);
      if (end >= 0) { mark = ""; return [{ w: w.slice(0, end), tone }, { w: w.slice(end + 2), tone: "" }]; }
      return [{ w, tone }];
    });
    const lines: (typeof words)[] = [[]]; let at = 0;
    const gap = g.measureText(" ").width, wide = (w: (typeof words)[number]) => w.reduce((n, p) => n + g.measureText(p.w).width, 0);
    for (const w of words) { const n = wide(w); if (at + n > cardW - 2 * pad && at) { lines.push([]); at = 0; } lines[lines.length - 1].push(w); at += n + gap; }
    const h = lines.length * size * 1.32 + 2 * pad, x = q.who === "rev" ? W * 0.5 - cardW * 0.7 : W * 0.5 - cardW * 0.3, y = q.y * H - h / 2;
    return { q, lines, gap, x, y, h, wide };
  });
  cards.forEach(({ q, lines, gap, x, y, h }, i) => {
    g.save(); g.translate(x + cardW / 2, y + h / 2); g.rotate(q.who === "rev" ? -0.016 : 0.016); g.translate(-cardW / 2, -h / 2);
    g.fillStyle = bg; g.fillRect(-13 * u, -13 * u, cardW + 26 * u, h + 26 * u);
    g.fillStyle = "#fff"; g.fillRect(0, 0, cardW, h);
    lines.forEach((l, k) => {
      let xx = pad;
      for (const w of l) { for (const p of w) { const n = g.measureText(p.w).width, yy = pad + size * (0.68 + k * 1.32); if (p.tone) { g.fillStyle = p.tone === "-" ? "#ff968d" : "#62e29c"; g.fillRect(xx - gap / 2, yy - size * 0.62, n + gap, size * 1.2); } xx += n; } xx += gap; }
      xx = pad; g.fillStyle = g.strokeStyle = bg; g.lineWidth = 1.6; g.lineJoin = "round";
      for (const w of l) { for (const p of w) { const yy = pad + size * (0.68 + k * 1.32); g.fillText(p.w, xx, yy); g.strokeText(p.w, xx, yy); xx += g.measureText(p.w).width; } xx += gap; }
    });
    g.restore();
    const s = 17 * u, px = q.who === "rev" ? x - 4.4 * s : x + cardW + 4.4 * s, py = y + h / 2 + 3.4 * s;
    if (q.who === "rev") person(g, px, py, s, REV, bg, "glasses"); else authors(g, px, py, s, bg);
    boxes.push({ a: x - 18 * u, b: x + cardW + 18 * u, c: y - 18 * u, d: y + h + 18 * u }, { a: px - 4 * s, b: px + 4 * s, c: py - 7 * s, d: py + 4 });
    if (i && q.reply) {
      const p = cards[i - 1], right = q.who === "auth", x0 = right ? p.x + cardW : p.x, y0 = p.y + p.h * 0.6, x1 = right ? x + cardW * 0.78 : x + cardW * 0.22, y1 = y - 16 * u;
      link({ x: x1, y: y1 }, { x: x0 + (right ? 16 : -16) * u, y: y0 }, { x: x1, y: y0 }, q.reply === "a" ? RED : GREEN, 7 * u, 5);
    }
  });

  function link(a: Pt, b: Pt, via: Pt, color: number[], thick: number, dense: number, kind = 0) {
    const n = Math.hypot(b.x - a.x, b.y - a.y) * dense;
    for (let i = 0; i < n; i++) {
      const t = i / n, q = 1 - t, r = (rand() + rand() - 1) * thick, s = (rand() + rand() - 1) * thick;
      put(q * q * a.x + 2 * q * t * via.x + t * t * b.x + r, q * q * a.y + 2 * q * t * via.y + t * t * b.y + s, color, (1.9 + rand()) * Math.max(0.8, u), kind);
    }
  }

  const top = base - 0.5 * H, tall = 0.36 * H, reach = Math.min(135 * u, W * 0.12);
  const nodes = graph.sizes.map((n, i) => Array.from({ length: n }, (_, k): Pt => {
    const cols = n > 8 ? 4 : 2, rows = Math.ceil(n / cols), r = Math.floor(k / cols), c = k % cols;
    return { x: home.stops[i].x + (((c + (r % 2) * 0.5 + 0.25) / cols) * 2 - 1) * reach + (rand() - 0.5) * 12 * u, y: top + ((r + 0.5) / rows) * tall + (rand() - 0.5) * 14 * u };
  }));
  for (const { from, to, label } of graph.links) {
    const a = nodes[from[0]]?.[from[1]], b = nodes[to[0]]?.[to[1]];
    if (a && b) link(a, b, { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 40 * u }, label === "a" ? RED : GREEN, 1.8 * u, 0.75);
  }
  nodes.forEach((ns, i) => {
    const to = home.stops[i], y1 = base + to.y;
    for (const n of ns) {
      g.beginPath(); g.arc(n.x, n.y, 17 * u, 0, 7); g.fillStyle = bg; g.fill();
      g.beginPath(); g.arc(n.x, n.y, 12.5 * u, 0, 7); g.fillStyle = i === 1 ? AUTH : REV; g.fill();
      boxes.push({ a: n.x - 18 * u, b: n.x + 18 * u, c: n.y - 18 * u, d: n.y + 18 * u });
      link({ x: n.x, y: n.y + 15 * u }, { x: to.x, y: y1 }, { x: to.x, y: n.y + (y1 - n.y) * 0.45 }, i === 1 ? [255, 181, 71] : [169, 210, 255], 1.4 * u, 0.3);
    }
  });

  const px = g.getImageData(0, 0, W, S).data, [r0, g0, b0] = [px[(W * S - 1) * 4], px[(W * S - 1) * 4 + 1], px[(W * S - 1) * 4 + 2]];
  const scan = (x0: number, x1: number, y0: number, y1: number, cell: number, skip: number) => {
    for (let y = Math.max(0, y0); y < Math.min(S, y1); y += cell) {
      const near = boxes.slice(0, skip).filter(q => y > q.c && y < q.d);
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x += cell) {
        if (near.some(q => x > q.a && x < q.b)) continue;
        const xx = Math.min(W - 1, x + rand() * cell), yy = Math.min(S - 1, y + rand() * cell), i = ((yy | 0) * W + (xx | 0)) * 4;
        const far = (Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0)) / 420;
        if (far > 0.05 && rand() < 0.24 + far * 1.15) put(xx, yy, [px[i], px[i + 1], px[i + 2]], cell * (0.62 + rand() * 0.4), 0);
      }
    }
  };
  scan(0, W, 0, S, Math.max(3.6, 4.2 * u), boxes.length);
  boxes.forEach((q, i) => scan(q.a, q.b, q.c, q.d, Math.max(1.6, 2 * u), i));

  const { curve, mid } = home;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i], n = Math.hypot(b.x - a.x, b.y - a.y) * 3, c = smooth(-24 * u, 24 * u, mid - a.y), tone = RED.map((q, j) => q + (GREEN[j] - q) * c);
    for (let k = 0; k < n; k++) { const t = rand(); put(a.x + (b.x - a.x) * t, base + a.y + (b.y - a.y) * t + (rand() + rand() - 1) * 3.4, tone, 2.7, 1); }
  }
  return { data: new Float32Array(out), count: out.length / STRIDE, height: S };
}
