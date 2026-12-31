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
