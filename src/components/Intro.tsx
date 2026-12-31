import { useEffect, useRef, useState } from "react";
import { buildDescent, STRIDE, type Graph, type Pt } from "../lib/descent";

const VERT = `
attribute vec2 at; attribute vec3 rgb; attribute vec3 more;
uniform vec2 box; uniform float cam, t, leave, ratio, hush; uniform vec4 title;
varying vec4 tone;
void main() {
  float seed = more.y, wave = fract(seed * 57.31), down = (at.y - cam) / box.y;
  float born = smoothstep(0., 1., (t - seed * .45 - clamp(down, 0., 1.) * .3) / .55);
  vec2 p = at - vec2(0., cam);
  p += (1. - born) * vec2((wave - .5) * 130., -90. - 260. * wave);
  p += vec2(sin(t * 1.7 + seed * 40.), cos(t * 1.4 + wave * 40.)) * .7;
  float gone = more.z > .5 ? smoothstep(.72, 1., leave) : smoothstep(0., 1., (leave - seed * .4) / .5);
  if (more.z < .5) p += gone * vec2((wave - .5) * 60., 120. + 170. * seed);
  vec2 off = max(max(title.xy - p, p - title.zw), 0.);
  if (more.z < .5) gone = max(gone, hush * (1. - smoothstep(0., 46., length(off))));
  gl_Position = vec4(p.x / box.x * 2. - 1., 1. - p.y / box.y * 2., 0., 1.);
  gl_PointSize = more.x * ratio;
  tone = vec4(rgb, born * (1. - gone));
}`;
const FRAG = `
precision mediump float; varying vec4 tone;
void main() { float a = tone.a * smoothstep(.5, .36, length(gl_PointCoord - .5)); gl_FragColor = vec4(tone.rgb * a, a); }`;

const MOVE = [1.1, 6.3], LEAVE = 6.9, OUT = 1.05;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };

function start(gl: WebGLRenderingContext, data: Float32Array) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  ([["at", 2, 0], ["rgb", 3, 2], ["more", 3, 5]] as const).forEach(([name, n, from]) => {
    const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, STRIDE * 4, from * 4);
  });
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return (name: string) => gl.getUniformLocation(prog, name);
}

export type Stage = "wait" | "move" | "title" | "leave" | "done";

export default function Intro({ graph, failed, onStage }: { graph: Graph | undefined; failed: boolean; onStage: (s: Stage) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [font, setFont] = useState(false);
  useEffect(() => { const on = () => setFont(true); document.fonts.load(`700 40px ${getComputedStyle(document.body).fontFamily}`).then(on, on); }, []);
  useEffect(() => { if (failed) onStage("done"); }, [failed, onStage]);
  useEffect(() => {
    if (!graph || !font) { const late = setTimeout(() => onStage("done"), 2500); return () => clearTimeout(late); }
    const cv = ref.current!, line = document.querySelector<SVGPathElement>(".home-line"), m = line?.getScreenCTM();
    const gl = cv.getContext("webgl", { antialias: false, premultipliedAlpha: true });
    if (!line || !m || !gl) { onStage("done"); return; }
    const box = cv.getBoundingClientRect(), W = Math.round(box.width), H = Math.round(box.height), ratio = Math.min(2, devicePixelRatio || 1);
    const place = (x: number, y: number): Pt => ({ x: x * m.a + m.e - box.left, y: y * m.d + m.f - box.top });
    const len = line.getTotalLength(), curve = Array.from({ length: 241 }, (_, i) => { const q = line.getPointAtLength(len * i / 240); return place(q.x, q.y); });
    const stops = [...document.querySelectorAll<SVGCircleElement>(".home-pt circle")].map(c => place(c.cx.baseVal.value, c.cy.baseVal.value));
    const bg = getComputedStyle(document.querySelector(".topbar")!).backgroundColor, [r, g, b] = bg.match(/[\d.]+/g)!.map(v => +v / 255);
    const mid = place(0, document.querySelector<SVGLineElement>(".home-mid")!.y1.baseVal.value).y;
    const dots = buildDescent(W, H, { curve, stops, mid }, graph, bg, getComputedStyle(document.body).fontFamily);
    const h1 = document.querySelector(".home h1")!, range = document.createRange(); range.selectNodeContents(h1);
    const words = range.getBoundingClientRect();
    cv.width = W * ratio; cv.height = H * ratio; gl.viewport(0, 0, cv.width, cv.height);
    const at = start(gl, dots.data);
    if (!at) { onStage("done"); return; }
    gl.uniform2f(at("box"), W, H); gl.uniform1f(at("ratio"), ratio);
    gl.uniform4f(at("title"), words.left - box.left, words.top - box.top, words.right - box.left, words.bottom - box.top);
    const cam = at("cam"), time = at("t"), leave = at("leave"), hush = at("hush"), t0 = performance.now();
    let raf = 0, stage: Stage = "move", quit = Infinity, speed = 1;
    const go = (s: Stage) => { if (s !== stage) { stage = s; onStage(s); } };
    onStage("move");
    const frame = () => {
      const t = (performance.now() - t0) / 1000, from = Math.min(LEAVE, quit), l = clamp((t - from) / OUT * speed);
      const shade = 1 - ease(l * 1.25);
      gl.clearColor(r * shade, g * shade, b * shade, shade); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(cam, (dots.height - H) * ease((Math.min(t, quit) - MOVE[0]) / (MOVE[1] - MOVE[0])));
      gl.uniform1f(time, t); gl.uniform1f(leave, l); gl.uniform1f(hush, clamp((t - MOVE[1] + 0.9) / 0.5)); gl.drawArrays(gl.POINTS, 0, dots.count);
      if (l >= 1) { go("done"); return; }
      go(l > 0 ? "leave" : t > MOVE[1] - 0.35 ? "title" : "move");
      raf = requestAnimationFrame(frame);
    };
    const skip = () => { if (quit === Infinity) { quit = (performance.now() - t0) / 1000; speed = 2; } };
    const end = () => onStage("done"), stop = (e: Event) => { e.preventDefault(); skip(); };
    raf = requestAnimationFrame(frame);
    addEventListener("keydown", skip); addEventListener("resize", end);
    cv.addEventListener("wheel", stop, { passive: false }); cv.addEventListener("touchmove", stop, { passive: false });
    cv.addEventListener("pointerdown", skip); cv.addEventListener("webglcontextlost", end);
    return () => { cancelAnimationFrame(raf); removeEventListener("keydown", skip); removeEventListener("resize", end); };
  }, [graph, font, onStage]);
  return <canvas ref={ref} className="intro" aria-hidden="true" />;
}
