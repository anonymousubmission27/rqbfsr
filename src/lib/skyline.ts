import type { Year } from "./route";

type G = CanvasRenderingContext2D;
export const CITY: Record<Year, string> = { "2025": "Singapore", "2026": "Rio de Janeiro" };

const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const ink = (g: G, a: number) => { g.fillStyle = g.strokeStyle = `rgba(0,0,0,${a})`; };
const poly = (g: G, pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, -y) : g.moveTo(x, -y)); g.closePath(); g.fill(); };
const wipe = (g: G, draw: () => void) => { g.save(); g.globalCompositeOperation = "destination-out"; ink(g, 1); draw(); g.restore(); };
const bar = (g: G, x: number, w: number, y: number, h: number) => g.fillRect(x, -y - h, w, h);
const curve = (g: G, from: number[], ...parts: number[][]) => {
  g.beginPath(); g.moveTo(from[0], -from[1]);
  for (const p of parts) g.bezierCurveTo(p[0], -p[1], p[2], -p[3], p[4], -p[5]);
};
const line = (g: G, w: number, ...pts: number[][]) => { g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, -y) : g.moveTo(x, -y)); g.stroke(); };

function tower(g: G, x: number, w: number, h: number, a: number, top: "flat" | "slope" | "step" | "spire", rows = 9) {
  wipe(g, () => bar(g, x - 2.5, w + 5, 0, h));
  ink(g, a);
  if (top === "slope") poly(g, [[x, 0], [x, h], [x + w, h - w * 0.55], [x + w, 0]]); else bar(g, x, w, 0, h);
  if (top === "step") { bar(g, x + w * 0.2, w * 0.6, h, 12); bar(g, x + w * 0.36, w * 0.28, h + 12, 8); }
  if (top === "spire") { poly(g, [[x + w * 0.2, h], [x + w * 0.5, h + 20], [x + w * 0.8, h]]); line(g, 2.4, [x + w / 2, h], [x + w / 2, h + 40]); }
  wipe(g, () => { for (let y = 10; y < h - 12; y += rows) bar(g, x + 4, w - 8, y, 2.6); });
}

function singapore(g: G) {
  const r = rng(11);
  for (let x = -620; x < 2060; x += 30 + r() * 12) tower(g, x, 24 + r() * 14, 34 + r() * 52, 0.3, "flat", 11);
  ([[196, 38, 150, "flat"], [238, 34, 205, "step"], [276, 44, 172, "slope"], [324, 40, 262, "flat"], [368, 36, 226, "spire"], [408, 46, 288, "slope"], [458, 38, 250, "step"], [500, 44, 196, "flat"], [548, 36, 232, "slope"], [588, 42, 158, "step"]] as const)
    .forEach(([x, w, h, top], i) => tower(g, x, w, h, i % 2 ? 0.62 : 0.86, top));
  for (const [cx, w] of [[52, 128], [150, 104]]) {
    wipe(g, () => { g.beginPath(); g.ellipse(cx, 0, w / 2 + 4, w * 0.44 + 4, 0, Math.PI, 0); g.fill(); });
    ink(g, 0.85); g.beginPath(); g.ellipse(cx, 0, w / 2, w * 0.44, 0, Math.PI, 0); g.fill();
    wipe(g, () => { for (let k = -5; k <= 5; k++) { g.lineWidth = 2; g.beginPath(); g.ellipse(cx, 0, Math.abs(k) * w * 0.095 + 0.1, w * 0.44, 0, Math.PI, 0); g.stroke(); } for (let y = 9; y < w * 0.4; y += 9) bar(g, cx - w / 2, w, y, 1.6); });
  }
  const m = 702;
  wipe(g, () => bar(g, m - 34, 74, 0, 64));
  ink(g, 0.95); bar(g, m - 22, 44, 0, 9); bar(g, m - 15, 30, 9, 6);
  curve(g, [m - 10, 15], [m - 20, 34, m - 8, 44, m - 12, 58], [m - 10, 76, m + 14, 76, m + 14, 60], [m + 16, 44, m + 8, 32, m + 12, 15]); g.fill();
  g.lineWidth = 3; curve(g, [m - 13, 58], [m - 34, 62, m - 46, 40, m - 48, 2]); g.stroke();
  const b = 830;
  wipe(g, () => bar(g, b - 26, 372, 0, 276));
  for (let k = 0; k < 3; k++) {
    const x = b + k * 104;
    ink(g, 0.95); poly(g, [[x, 0], [x + 12, 226], [x + 34, 226], [x + 30, 0]]);
    ink(g, 0.6); poly(g, [[x + 40, 0], [x + 36, 226], [x + 56, 226], [x + 76, 0]]);
    wipe(g, () => { for (let y = 12; y < 220; y += 9) bar(g, x - 4, 88, y, 2.4); });
  }
  ink(g, 1); curve(g, [b - 24, 246], [b + 40, 232, b + 200, 226, b + 322, 238], [b + 336, 242, b + 340, 252, b + 330, 252], [b + 200, 248, b + 60, 250, b - 24, 246]); g.fill();
  for (let x = b + 10; x < b + 300; x += 17) { g.beginPath(); g.arc(x, -254, 4.5, 0, 7); g.fill(); }
  const l = 1160;
  ink(g, 0.9);
  for (let k = -3; k <= 3; k++) { g.save(); g.translate(l, -6); g.rotate(k * 0.36); g.beginPath(); g.ellipse(0, -34 + Math.abs(k) * 2, 8.5, 32, 0, 0, 7); g.fill(); g.restore(); }
  for (const [x, h] of [[1216, 104], [1254, 140], [1290, 90]]) {
    wipe(g, () => poly(g, [[x - 36, h + 10], [x + 36, h + 10], [x + 8, 0], [x - 8, 0]]));
    ink(g, 0.95); curve(g, [x - 5, 0], [x - 3, h * 0.6, x - 8, h * 0.75, x - 32, h], [x - 10, h - 7, x + 10, h - 7, x + 32, h], [x + 8, h * 0.75, x + 3, h * 0.6, x + 5, 0]); g.fill();
    wipe(g, () => { for (let k = -3; k <= 3; k++) line(g, 1.8, [x + k * 1.2, h * 0.66], [x + k * 9, h + 2]); });
  }
  const f = 1396, R = 80, cy = 100;
  wipe(g, () => { g.beginPath(); g.arc(f, -cy, R + 9, 0, 7); g.fill(); bar(g, f - 40, 80, 0, 40); });
  ink(g, 0.95); g.lineWidth = 6; g.beginPath(); g.arc(f, -cy, R, 0, 7); g.stroke();
  for (let k = 0; k < 14; k++) { const t = k * Math.PI / 7; ink(g, 0.42); line(g, 1.8, [f, cy], [f + R * Math.cos(t), cy + R * Math.sin(t)]); ink(g, 1); g.beginPath(); g.arc(f + (R + 5) * Math.cos(t), -cy - (R + 5) * Math.sin(t), 5, 0, 7); g.fill(); }
  ink(g, 0.95); line(g, 5, [f - 36, 0], [f, cy], [f + 36, 0]); bar(g, f - 48, 96, 0, 10);
}

function rio(g: G) {
  const r = rng(5), hill = (a: number, from: number[], ...parts: number[][]) => {
    const go = () => { curve(g, from, ...parts); g.lineTo(parts[parts.length - 1][4], 0); g.lineTo(from[0], 0); g.closePath(); g.fill(); };
    wipe(g, () => { g.lineWidth = 7; go(); g.stroke(); }); ink(g, a); go();
  };
  hill(0.24, [-640, 60], [-480, 170, -380, 90, -240, 120], [-100, 200, 40, 90, 160, 150], [330, 240, 560, 120, 760, 130], [900, 180, 1040, 90, 1180, 110], [1330, 160, 1480, 80, 1620, 120], [1760, 160, 1920, 70, 2080, 90]);
  hill(0.46, [-90, 0], [-40, 60, -20, 176, 30, 190], [70, 192, 80, 130, 112, 122], [140, 118, 144, 156, 172, 158], [214, 158, 236, 60, 290, 0]);
  hill(0.74, [210, 0], [290, 34, 330, 76, 380, 126], [404, 164, 420, 196, 446, 200], [474, 198, 488, 158, 524, 126], [590, 80, 660, 42, 760, 0]);
  const c = 446, y = 198;
  wipe(g, () => { bar(g, c - 16, 32, y, 100); bar(g, c - 56, 112, y + 56, 24); });
  ink(g, 1); bar(g, c - 9, 18, y - 2, 13);
  poly(g, [[c - 9, y + 11], [c - 7, y + 40], [c - 10, y + 62], [c - 48, y + 66], [c - 50, y + 73], [c - 12, y + 77], [c - 5, y + 80], [c + 5, y + 80], [c + 12, y + 77], [c + 50, y + 73], [c + 48, y + 66], [c + 10, y + 62], [c + 7, y + 40], [c + 9, y + 11]]);
  g.beginPath(); g.ellipse(c, -y - 87, 6, 8, 0, 0, 7); g.fill();
  hill(0.34, [1290, 0], [1340, 40, 1372, 96, 1420, 104], [1470, 110, 1500, 70, 1552, 74], [1610, 78, 1650, 30, 1720, 0]);
  hill(0.6, [866, 0], [908, 30, 926, 84, 972, 100], [1010, 112, 1046, 106, 1070, 84], [1100, 56, 1120, 24, 1160, 0]);
  hill(0.95, [1084, 0], [1112, 22, 1120, 62, 1126, 108], [1132, 158, 1140, 206, 1172, 228], [1198, 245, 1240, 245, 1268, 222], [1300, 194, 1308, 146, 1326, 104], [1344, 62, 1370, 26, 1416, 0]);
  wipe(g, () => {
    g.lineWidth = 0.8;
    const rock = (from: number[], ...parts: number[][]) => { curve(g, from, ...parts); g.stroke(); };
    rock([1262, 208], [1284, 184, 1292, 142, 1308, 104], [1314, 88, 1322, 74, 1331, 62]);
    rock([1262, 178], [1272, 152, 1278, 126, 1290, 98]);
    rock([1246, 206], [1251, 196, 1255, 186, 1258, 176]);
    rock([1164, 206], [1152, 188, 1148, 160, 1144, 130]);
    rock([1170, 176], [1166, 160, 1164, 146, 1162, 132]);
  });
  const bushes = (a: number, x0: number, x1: number, h: number) => {
    const row = () => { g.beginPath(); g.moveTo(x0, 0); for (let x = x0, k = 0; x < x1; x += 17, k++) { const y = h * Math.sin(Math.PI * (x - x0 + 8) / (x1 - x0)) * (0.8 + 0.4 * ((k * 7) % 5) / 5); g.arc(x + 8, -y, 9.5, Math.PI, 0); } g.lineTo(x1, 0); g.closePath(); };
    wipe(g, () => { row(); g.fill(); }); ink(g, a); row(); g.fill();
  };
  bushes(0.62, 1096, 1398, 26);
  ink(g, 0.95); g.beginPath(); g.roundRect(990, -113, 26, 9, 3); g.fill(); g.beginPath(); g.roundRect(1206, -245, 28, 9, 3); g.fill();
  g.lineWidth = 1.3; curve(g, [1014, 111], [1080, 138, 1150, 182, 1208, 242]); g.stroke();
  wipe(g, () => bar(g, 1088, 32, 134, 28)); ink(g, 1); line(g, 1.3, [1080, 143], [1124, 172], [1124, 172]); line(g, 1.6, [1104, 158], [1104, 150]);
  g.beginPath(); g.roundRect(1091, -151, 26, 15, 5); g.fill();
  for (let x = -620; x < 2060; x += 25 + r() * 8) {
    if (x > 1040 && x < 1392) continue;
    const near = x > 540 && x < 900;
    tower(g, x, 20 + r() * 9, (near ? 46 : 26) + r() * (near ? 62 : 34), 0.55 + r() * 0.35, r() < 0.2 ? "step" : "flat", 8);
  }
  for (const [x, h, k] of [[70, 118, 1], [104, 92, -1], [1424, 126, -1], [1462, 98, 1]]) {
    const tx = x + 14 * k;
    wipe(g, () => { g.beginPath(); g.arc(tx, -h, 30, 0, 7); g.fill(); g.lineWidth = 13; curve(g, [x, 0], [x, h * 0.4, x + 4 * k, h * 0.7, tx, h]); g.stroke(); });
    ink(g, 1); g.lineWidth = 5; curve(g, [x, 0], [x, h * 0.4, x + 4 * k, h * 0.7, tx, h]); g.stroke();
    g.lineWidth = 4.4; for (const t of [-2.75, -2.2, -1.6, -1, -0.4, 0.15]) { curve(g, [tx, h], [tx + 16 * Math.cos(t), h - 16 * Math.sin(t) + 10, tx + 28 * Math.cos(t), h - 26 * Math.sin(t) + 4, tx + 36 * Math.cos(t), h - 28 * Math.sin(t) - 14]); g.stroke(); }
  }
}

export function drawSkyline(cv: HTMLCanvasElement, year: Year, W: number, horizon: number, below: number, color: string) {
  const ratio = Math.min(2, devicePixelRatio || 1), R = 2, w = W * R, h = horizon * R, city = document.createElement("canvas");
  city.width = w; city.height = h;
  const g = city.getContext("2d", { willReadFrequently: true })!, s = Math.min(1.35, Math.max(0.62, W / 1500), (horizon - 132) / 330);
  g.scale(R, R); g.translate(W / 2 - 740 * s, horizon); g.scale(s, s); g.lineCap = g.lineJoin = "round";
  (year === "2025" ? singapore : rio)(g);
  const image = g.getImageData(0, 0, w, h), px = image.data, solid = new Uint8ClampedArray(w * h), [cr, cg, cb] = color.match(/[\d.]+/g)!.map(Number);
  for (let i = 0; i < solid.length; i++) solid[i] = px[i * 4 + 3];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, left = x ? i - 1 : i, right = x < w - 1 ? i + 1 : i, up = y ? i - w : i, down = y < h - 1 ? i + w : i;
    px[i * 4] = cr; px[i * 4 + 1] = cg; px[i * 4 + 2] = cb;
    px[i * 4 + 3] = Math.min(235, (Math.abs(solid[right] - solid[left]) + Math.abs(solid[down] - solid[up])) * 1.1);
  }
  g.putImageData(image, 0, 0);

  const out = cv.getContext("2d")!, H = horizon + below;
  cv.width = W * ratio; cv.height = H * ratio; out.scale(ratio, ratio);
  out.drawImage(city, 0, 0, W, horizon);
  out.save(); out.translate(0, horizon * 2 + 4); out.scale(1, -1); out.beginPath(); out.rect(0, horizon - below, W, below); out.clip(); out.drawImage(city, 0, 0, W, horizon); out.restore();
  const fade = out.createLinearGradient(0, horizon, 0, H); fade.addColorStop(0, "rgba(0,0,0,.72)"); fade.addColorStop(0.7, "#000");
  out.globalCompositeOperation = "destination-out"; out.fillStyle = fade; out.fillRect(0, horizon + 1, W, below);
}
