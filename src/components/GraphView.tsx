import cytoscape, {
  type CollectionReturnValue, type Core, type EdgeSingular, type NodeSingular, type Position, type Stylesheet,
} from "cytoscape";
import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import { downloadText, toApx } from "../lib/exportApx";
import { chainsThrough, type ChainDir, type ChainSet } from "../lib/chains";
import { applyFilters, graphElements, graphStyle, highlightChain, highlightClass } from "../lib/graph";
import {
  ASPECTS, DEFAULT_ASPECT_WEIGHTS, REL, fmtScore, graphIndex, graphThreads, isAspectWeights, scoreColOf, scoreName, scoreOf,
  type AspectWeights, type MetaScore,
} from "../lib/model";
import { EVAL_SEMANTICS, evaluate, withMeans } from "../lib/evaluation";
import { oneOf, usePref } from "../lib/prefs";
import { isPolList, polarityOf, type Polarity } from "../lib/polarity";
import type { ColorBy, FocusMode, GraphFilters, GraphIndex, NodeClass, Paper } from "../lib/types";
import GraphPanel from "./GraphPanel";
import Menu from "./Menu";
import SemanticsMenu from "./SemanticsMenu";
import { LABEL_NAME, LABEL_VALUE, PARAMS_LABEL, SEM_GRADIENT, computeSemantics, semColor, semLabel, usesGamma, usesParams, type Label, type SemResult } from "../lib/semantics";
import Icon from "./Icon";

interface Props {
  paper: Paper;
  scoreCol: string;
  scoreCols: string[];
  /** score of the meta-review: as the reviewers, fixed 1, or a column of its own */
  metaScore: MetaScore;
  sel: string | null;
  onSel: (nid: string | null) => void;
  onShowInText: (nid: string) => void;
  /** theme in use; changes only once the theme is applied to the page (see App) */
  dark: boolean;
  /** what the graph shows at first: rebuttals, meta-review, threads left out */
  preset?: { authors: boolean; meta: boolean; hidden: number[] };
}

interface Tip {
  id: string;
  isNode: boolean;
  pos: Position;
}

/** A chain of the "paths" mode: direction and position in its list. */
export interface ChainRef {
  dir: ChainDir;
  i: number;
}

/** What to do with the viewport once the filters of a new selection are applied. */
type PendingView = "center" | "soft" | "clear" | "fit-visible" | null;

/**
 * Space of the canvas covered by the overlays: the legend at the bottom, the legend of the semantics and the
 * classification table at the top (each at most 40% of the height, so that a tall legend leaves room to the graph).
 */
function overlayInsets(cy: Core): { top: number; bottom: number } {
  const box = cy.container()?.parentElement;
  const cap = cy.height() * 0.4;
  const height = (sel: string) => {
    const el = box?.querySelector<HTMLElement>(sel);
    return el ? el.offsetHeight + 10 : 0;
  };
  return { top: Math.min(cap, Math.max(height(".gsemlegend"), height(".gclass"))), bottom: Math.min(cap, height(".glegend")) };
}

/** Viewport that fits eles in the part of the canvas left free by the overlays (cytoscape's fit uses all of it). */
function fitView(cy: Core, eles: CollectionReturnValue, padding: number): { zoom: number; pan: Position } | null {
  if (eles.empty()) return null;
  const bb = eles.boundingBox({});
  const { top, bottom } = overlayInsets(cy);
  const w = cy.width(), h = cy.height();
  const aw = Math.max(w - 2 * padding, 1), ah = Math.max(h - top - bottom - 2 * padding, 1);
  const zoom = Math.min(cy.maxZoom(), Math.max(cy.minZoom(), Math.min(aw / Math.max(bb.w, 1), ah / Math.max(bb.h, 1))));
  return { zoom, pan: { x: (w - bb.w * zoom) / 2 - bb.x1 * zoom, y: top + padding + (ah - bb.h * zoom) / 2 - bb.y1 * zoom } };
}

/** Viewport with the node in the centre of the free part of the canvas. */
function centerView(cy: Core, node: NodeSingular, zoom: number): { zoom: number; pan: Position } {
  const { top, bottom } = overlayInsets(cy);
  const p = node.position();
  return { zoom, pan: { x: cy.width() / 2 - p.x * zoom, y: top + (cy.height() - top - bottom) / 2 - p.y * zoom } };
}

/** Moves the viewport to v, animated or at once. */
function goTo(cy: Core, v: { zoom: number; pan: Position } | null, animate = true): void {
  if (!v) return;
  if (animate) cy.animate(v, { duration: 300 });
  else cy.viewport(v);
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName) || t.isContentEditable);

export default function GraphView({ paper, scoreCol, scoreCols, metaScore, sel, onSel, onShowInText, dark, preset }: Props) {
  // each part can be left out: the values are then computed on what is left
  const [withAuthors, setShowAuthors] = useState(preset?.authors ?? true);
  const [metaPref, setMetaPref] = useState(preset?.meta ?? true);
  const hasMeta = !!paper.metareview;
  const withMeta = hasMeta && metaPref;
  // threads (reviewers) left out of the graph, of the semantics and of the export: the menu Thread
  const [hidden, setHidden] = useState<number[]>(preset?.hidden ?? []);
  // the controls of the semantics and of the representations: on request
  const [adv, setAdv] = usePref("g-adv", false);
  // initial weights of the criteria (Soundness, Presentation, Contribution): semantics, comparison, colours, .apx
  const [aspW, setAspW] = usePref<AspectWeights>("criteria-weights", DEFAULT_ASPECT_WEIGHTS, isAspectWeights);
  // polarities of the reviewer arguments left out (chips Strengths / Weaknesses): the arguments and their relations
  const [hidePol, setHidePol] = usePref<Polarity[]>("g-hidepol", [], isPolList);
  const g = graphIndex(paper, withMeta, withAuthors, hidden, hidePol);
  const aspKey = ASPECTS.map(k => aspW[k]).join(",");
  const [sup, setSup] = useState(true);
  const [att, setAtt] = useState(true);
  const [iso, setIso] = usePref("g-iso", true);
  const [focus, setFocus] = usePref<FocusMode>("g-focus", "fade", oneOf("fade", "near", "chain", "paths"));
  const [panel, setPanel] = usePref("g-panel", true);
  const [colorBy, setColorBy] = usePref<ColorBy>("g-color", "role", oneOf("role", "polarity"));
  const [edgeSel, setEdgeSel] = useState<string | null>(null);
  const [hist, setHist] = useState<string[]>([]);
  // class of nodes highlighted from the legend or the panel: pinned with a click, previewed on hover
  const [hiPinned, setHiPinned] = useState<NodeClass | null>(null);
  const [hiHover, setHiHover] = useState<NodeClass | null>(null);
  const hi = hiHover ?? hiPinned;
  const toggleHi = useCallback((k: NodeClass) => setHiPinned(p => (p === k ? null : k)), []);
  useEffect(() => { setHiPinned(null); setHiHover(null); }, [paper, colorBy, withMeta, withAuthors]);
  const [q, setQ] = useState("");
  const [mi, setMi] = useState(-1);
  const [cyVersion, setCyVersion] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  // semantics computed on this graph: the value in [0, 1] of each node colours it (strength, or IN 1 / UNDEC 0.5 / OUT 0)
  const [sem, setSem] = useState<SemResult | null>(null);
  const [labIdx, setLabIdx] = useState(0);
  const semValues = useMemo<Record<string, number> | null>(() => {
    if (!sem) return null;
    if (sem.strength) return sem.strength;
    const lab = sem.labelings?.[labIdx];
    return lab ? Object.fromEntries(Object.entries(lab).map(([id, l]) => [id, LABEL_VALUE[l]])) : null;
  }, [sem, labIdx]);
  // value of criteria, stances and Acceptance: from the semantics applied, or those of the evaluation
  const topValues = useMemo(() => (
    sem?.strength ? withMeans(g, sem.strength) : sem ? null : evaluate(paper, g, aspW)
  ), [paper, g, sem, aspW]);
  const filters: GraphFilters = useMemo(() => ({ sup, att, iso, thread: "all", focus }), [sup, att, iso, focus]);
  const [pinned, setPinned] = useState<ChainRef | null>(null);
  const [hoverChain, setHoverChain] = useState<ChainRef | null>(null);
  // "paths" mode: the chains through the selected node, towards the top and arriving at it
  const chains = useMemo<Record<ChainDir, ChainSet> | null>(() => (
    focus === "paths" && sel && g.node[sel]
      ? { out: chainsThrough(g, sel, "out", filters), in: chainsThrough(g, sel, "in", filters) }
      : null
  ), [focus, sel, g, filters]);
  useEffect(() => { setPinned(null); setHoverChain(null); }, [chains]);
  const shownRef = hoverChain ?? pinned;
  const shownChain = chains && shownRef ? chains[shownRef.dir].chains[shownRef.i] ?? null : null;
  const stepChain = useCallback((d: 1 | -1) => {
    if (!chains) return;
    const all: ChainRef[] = [
      ...chains.out.chains.map((_, i) => ({ dir: "out" as const, i })),
      ...chains.in.chains.map((_, i) => ({ dir: "in" as const, i })),
    ];
    if (!all.length) return;
    const k = pinned ? all.findIndex(r => r.dir === pinned.dir && r.i === pinned.i) : -1;
    setPinned(all[(k + d + all.length) % all.length]);
  }, [chains, pinned]);

  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const cyRef = useRef<Core | null>(null);
  const savedView = useRef<{ zoom: number; pan: Position } | null>(null);
  const refit = useRef(false);
  const pendingView = useRef<PendingView>(null);
  const needsFit = useRef(false);
  const tipLayer = useRef<TooltipHandle>(null);
  const styledWith = useRef("");
  const selRef = useRef(sel);
  selRef.current = sel;

  const selectNode = useCallback((id: string | null, center = false, record = true) => {
    const next = id && g.node[id] ? id : null;
    const cur = selRef.current;
    if (record && next && cur && cur !== next) setHist(h => [...h, cur]);
    if (!next) setHist([]);
    setEdgeSel(null);
    onSel(next);
    pendingView.current = next ? (center ? "center" : "soft") : "clear";
  }, [g, onSel]);

  const goBack = useCallback(() => {
    if (!hist.length) return;
    const prev = hist[hist.length - 1];
    setHist(hist.slice(0, -1));
    setEdgeSel(null);
    onSel(prev);
    pendingView.current = "center";
  }, [hist, onSel]);

  // a node or edge missing from the graph in use (meta-review, authors or its reviewer hidden): a node asked from the
  // text view shows again what hides it, anything else is deselected
  useEffect(() => {
    if (sel && !g.node[sel]) {
      const full = graphIndex(paper, true, true).node[sel];
      if (full && typeof full.thread === "number" && hidden.includes(full.thread)) {
        refit.current = true;
        setHidden(h => h.filter(i => i !== full.thread));
      }
      const pol = full?.kind === "rev" ? polarityOf(paper, sel) : null;
      if (pol && hidePol.includes(pol)) { refit.current = true; setHidePol(h => h.filter(k => k !== pol)); }
      if (full?.kind === "auth" && !withAuthors) { refit.current = true; setShowAuthors(true); }
      else if (full?.thread === "META") { refit.current = true; setMetaPref(true); }
      else if (!full) onSel(null);
    }
    if (edgeSel && !g.byId[edgeSel]) setEdgeSel(null);
    setHist(h => (h.every(id => g.node[id]) ? h : h.filter(id => g.node[id])));
  }, [g, sel, edgeSel, paper, hidden, hidePol, withAuthors, onSel, setMetaPref, setShowAuthors]);
  const changeHidden = (h: number[]) => {
    refit.current = true;
    setHidden(h);
  };

  const toggleMeta = () => {
    refit.current = true; // different layout: fit the new graph instead of keeping the viewport
    setMetaPref(v => !v);
  };
  const togglePol = (k: Polarity) => {
    refit.current = true;
    setHidePol(h => (h.includes(k) ? h.filter(x => x !== k) : [...h, k]));
  };
  const toggleAuthors = () => {
    refit.current = true;
    setShowAuthors(v => !v);
  };

  const handlers = useRef({ node: selectNode, edge: (eid: string) => { setEdgeSel(eid); onSel(null); } });
  handlers.current = { node: selectNode, edge: (eid: string) => { setEdgeSel(eid); onSel(null); } };

  // build the graph: again only when the layout changes (paper, score shown or not, "Reset"), keeping the
  // viewport; theme and score column only restyle it (effect below)
  useEffect(() => {
    if (!box.current) return;
    const prev = refit.current ? null : savedView.current;
    refit.current = false;
    const cy = cytoscape({
      container: box.current,
      elements: graphElements(paper, g),
      style: graphStyle(paper, scoreCol, scoreCols, colorBy, metaScore, aspW) as unknown as Stylesheet[],
      layout: { name: "preset" },
      minZoom: 0.05,
      maxZoom: 4,
      boxSelectionEnabled: false,
      wheelSensitivity: 0.25,
    });
    cy.nodes(".blk").ungrabify();
    cy.on("tap", "node.ac", e => handlers.current.node(e.target.id()));
    cy.on("tap", "edge.rel", e => handlers.current.edge(e.target.id()));
    cy.on("tap", e => { if (e.target === cy) handlers.current.node(null); });
    cy.on("dbltap", "node.ac", e => {
      const near = (e.target as NodeSingular).closedNeighborhood().filter(x => !x.hasClass("off"));
      goTo(cy, fitView(cy, near, 60));
    });
    // renderedMidpoint exists in cytoscape 3.30 but is missing from @types/cytoscape 3.21
    // the tooltip is updated imperatively: hovering does not re-render the graph view
    // element whose tooltip is shown (null: none)
    let tipFor: string | null = null;
    const show = (ele: NodeSingular | EdgeSingular) => {
      tipFor = ele.id();
      tipLayer.current?.show({ id: ele.id(), isNode: ele.isNode(), pos: ele.isNode() ? (ele as NodeSingular).renderedPosition()
        : (ele as EdgeSingular & { renderedMidpoint: () => Position }).renderedMidpoint() });
    };
    const hide = () => { tipFor = null; tipLayer.current?.hide(); };
    const enter = (ele: NodeSingular | EdgeSingular) => {
      ele.addClass("hov");
      if (ele.isNode()) ele.connectedEdges().addClass("hov");
      show(ele);
    };
    cy.on("mouseover", "node.ac, edge.rel", e => enter(e.target));
    cy.on("mouseout", "node.ac", e => { e.target.removeClass("hov"); e.target.connectedEdges().removeClass("hov"); hide(); });
    cy.on("mouseout", "edge", e => { e.target.removeClass("hov"); hide(); });
    // back on the same element after the pointer left the canvas over an overlay: cytoscape sends no new mouseover
    // (not while a node is being dragged, when the tooltip stays hidden)
    let dragging = false;
    cy.on("grab", () => { dragging = true; });
    cy.on("free", () => { dragging = false; });
    cy.on("mousemove", "node.ac, edge.rel", e => { if (!dragging && tipFor !== e.target.id()) enter(e.target); });
    cy.on("viewport grab", hide);
    // the pointer that leaves the canvas onto something above it (a menu, the legend, a panel) does not reach the
    // node's mouseout: the tooltip and the hover highlight are cleared when it leaves the canvas or a menu opens
    const clearHover = () => { hide(); cy.$(".hov").removeClass("hov"); };
    const container = box.current;
    container.addEventListener("mouseleave", clearHover);
    const onDown = (e: PointerEvent) => { if (!container.contains(e.target as Node)) clearHover(); };
    addEventListener("pointerdown", onDown, true);
    cyRef.current = cy;
    styledWith.current = `${dark}|${scoreCol}|${colorBy}|${metaScore}|${aspKey}`;
    if (prev) {
      cy.zoom(prev.zoom);
      cy.pan(prev.pan);
    } else if (selRef.current && g.node[selRef.current]) {
      pendingView.current = "center";
    } else {
      goTo(cy, fitView(cy, cy.elements(), 30), false);
    }
    // a box without a size yet (narrow layouts, hidden tab) gets the fit once it has one
    needsFit.current = !prev && !(cy.width() > 0 && cy.height() > 0);
    setCyVersion(v => v + 1);
    return () => {
      container.removeEventListener("mouseleave", clearHover);
      removeEventListener("pointerdown", onDown, true);
      savedView.current = { zoom: cy.zoom(), pan: { ...cy.pan() } };
      cy.destroy();
      cyRef.current = null;
    };
    // theme, score column and colours are left out on purpose: the restyle effect below handles them
  }, [paper, g, resetKey]);

  // theme or score column changed: new style on the same graph (positions, viewport and dragged nodes are kept)
  useEffect(() => {
    const cy = cyRef.current;
    const key = `${dark}|${scoreCol}|${colorBy}|${metaScore}|${aspKey}`;
    if (!cy || styledWith.current === key) return;
    styledWith.current = key;
    cy.style(graphStyle(paper, scoreCol, scoreCols, colorBy, metaScore, aspW) as unknown as Stylesheet[]);
  }, [dark, scoreCol, scoreCols, colorBy, metaScore, aspW, aspKey, paper, cyVersion]);

  // filters and focus, then the viewport change requested by the last selection
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    applyFilters(cy, g, filters, sel, edgeSel);
    const pv = pendingView.current;
    pendingView.current = null;
    const visible = () => cy.nodes(".ac").not(".off");
    if (pv === "fit-visible" || (sel && focus !== "fade" && (pv === "center" || pv === "soft"))) {
      goTo(cy, fitView(cy, visible(), 50));
    } else if (pv === "center" && sel) {
      goTo(cy, centerView(cy, cy.getElementById(sel) as NodeSingular, Math.max(cy.zoom(), 1.1)));
    } else if (pv === "clear" && focus !== "fade") {
      goTo(cy, fitView(cy, cy.elements(), 30));
    }
  }, [cyVersion, g, filters, sel, edgeSel, focus]);

  // the class of nodes highlighted from the legend
  useEffect(() => {
    const cy = cyRef.current;
    if (cy) highlightClass(cy, hi);
  }, [cyVersion, hi]);

  // the chain hovered or pinned in the panel ("paths" mode)
  useEffect(() => {
    const cy = cyRef.current;
    if (cy) highlightChain(cy, shownChain);
  }, [cyVersion, shownChain]);

  // colours of the semantics: data "sv" and class "sem" (style in graphStyle)
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.batch(() => {
      cy.nodes(".ac").forEach(n => {
        const v = semValues?.[n.id()];
        if (v == null) n.removeClass("sem");
        else { n.data("sv", v); n.addClass("sem"); }
        // updated weight written in the node: the strength of a gradual semantics
        const w = sem?.strength?.[n.id()];
        if (w == null) n.removeData("sw");
        else n.data("sw", w);
      });
      cy.nodes(".top").forEach(n => {
        const v = topValues?.[n.id()];
        if (v == null) n.removeData("val");
        else n.data("val", v);
        // with a gradual semantics the means take its colours too
        if (sem?.strength && v != null) { n.data("sv", v); n.addClass("sem"); }
      });
    });
  }, [cyVersion, semValues, sem, topValues]);

  // a pinned chain is brought into view
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !chains || !pinned) return;
    const c = chains[pinned.dir].chains[pinned.i];
    if (!c) return;
    const eles = cy.collection();
    for (const id of c.nodes) eles.merge(cy.getElementById(id));
    goTo(cy, fitView(cy, eles, 80));
  }, [pinned, chains]);

  // search: matches are outlined, Enter jumps to the next one
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return Object.values(g.node)
      .filter(n => n.id.toLowerCase().startsWith(needle) || n.label.toLowerCase().includes(needle) || n.text.toLowerCase().includes(needle))
      .map(n => n.id);
  }, [g, q]);
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.batch(() => {
      cy.nodes().removeClass("match");
      for (const id of matches) cy.getElementById(id).addClass("match");
    });
  }, [matches, cyVersion]);
  useEffect(() => setMi(-1), [matches]);
  const nextMatch = () => {
    if (!matches.length) return;
    const i = (mi + 1) % matches.length;
    setMi(i);
    selectNode(matches[i], true);
  };

  const fit = useCallback(() => {
    const cy = cyRef.current;
    if (cy) goTo(cy, fitView(cy, cy.elements(), 30));
  }, []);
  const zoomBy = useCallback((f: number) => {
    const cy = cyRef.current;
    if (cy) cy.animate({ zoom: { level: cy.zoom() * f, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } }, { duration: 150 });
  }, []);
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : area.current?.requestFullscreen?.());
  // weights of the .apx: the score shown in the graph, the first column when none is shown
  const apxCol = scoreCol || scoreCols[0] || "";
  // a result belongs to the graph and the weights it was computed on
  // a semantics applied is computed again, with the same settings, when its graph or its weights change (reviewer,
  // authors or meta-review hidden / shown, other score): the effect of the change shows at once
  const semRef = useRef<SemResult | null>(null);
  semRef.current = sem;
  const [semBusy, setSemBusy] = useState(false);
  const firstGraph = useRef(true);
  useEffect(() => {
    if (firstGraph.current) { firstGraph.current = false; return; }
    const prev = semRef.current;
    if (!prev) return;
    let live = true;
    setSemBusy(true);
    computeSemantics(paper, g, apxCol, scoreCols, prev.settings, () => {}, metaScore, aspW)
      .then(r => { if (live) { setSem(r); setLabIdx(i => (r.labelings && i < r.labelings.length ? i : 0)); } })
      .catch(() => { if (live) setSem(null); })
      .finally(() => { if (live) setSemBusy(false); });
    return () => { live = false; };
    // only the graph and the weights trigger it
  }, [g, apxCol, metaScore, aspKey]);
  const showSem = useCallback((r: SemResult) => { setSem(r); setLabIdx(0); }, []);
  const clearSem = useCallback(() => setSem(null), []);
  // the configuration of the export is in the name of the file, not on the button
  const apxName = `${paper.paper_id}${withMeta ? "" : "_nometa"}${withAuthors ? "" : "_noauth"}${hidden.length ? `_no${hidden.length}rev` : ""}${hidePol.map(k => `_no${k}`).join("")}.apx`;
  const exportApx = () => {
    const { text } = toApx(paper, apxCol, scoreCols, withMeta, withAuthors, hidden, metaScore, aspW, hidePol);
    downloadText(apxName, text);
  };
  const hoverEdge = useCallback((eid: string, on: boolean) => { cyRef.current?.getElementById(eid).toggleClass("hov", on); }, []);

  // keyboard shortcuts of the graph view
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { selectNode(null); setHiPinned(null); }
      else if (e.key === "Backspace") { e.preventDefault(); goBack(); }
      else if (e.key === "f" || e.key === "F") fit();
      else if (e.key === "+" || e.key === "=") zoomBy(1.3);
      else if (e.key === "-") zoomBy(1 / 1.3);
      else if (e.key === "p" || e.key === "P") setPanel(p => !p);
      else if (e.key === "/") { e.preventDefault(); search.current?.focus(); }
      else if (chains && (e.key === "ArrowRight" || e.key === "ArrowDown")) { e.preventDefault(); stepChain(1); }
      else if (chains && (e.key === "ArrowLeft" || e.key === "ArrowUp")) { e.preventDefault(); stepChain(-1); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [selectNode, goBack, fit, zoomBy, setPanel, chains, stepChain]);

  // the canvas follows the size of its box (sidebar, panel, window, full screen): at most one resize per frame, and
  // what was in the centre of the canvas stays in the centre (the graph does not slide when the box changes size)
  useEffect(() => {
    if (!box.current) return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cy = cyRef.current;
        if (!cy) return;
        const w0 = cy.width(), h0 = cy.height(); // size cached by cytoscape until resize()
        cy.resize();
        const w1 = cy.width(), h1 = cy.height();
        if (needsFit.current && w1 > 0 && h1 > 0) {
          needsFit.current = false;
          goTo(cy, fitView(cy, cy.elements(), 30), false);
        } else if (w0 > 0 && h0 > 0 && w1 > 0 && h1 > 0 && (w0 !== w1 || h0 !== h1)) {
          cy.panBy({ x: (w1 - w0) / 2, y: (h1 - h0) / 2 });
        }
      });
    });
    ro.observe(box.current);
    const fs = () => { cyRef.current?.resize(); fit(); };
    document.addEventListener("fullscreenchange", fs);
    return () => { cancelAnimationFrame(frame); ro.disconnect(); document.removeEventListener("fullscreenchange", fs); };
  }, [fit]);

  return (
    <div className="garea" ref={area}>
      <div className="gtoolbar">
        <div className="gsearch searchfield">
          <Icon name="search" size={15} />
          <input ref={search} type="search" placeholder="Find an argument  ( / )" aria-label="Find an argument"
            value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") { e.preventDefault(); nextMatch(); }
              if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            }} />
          <span className="cnt">{q.trim().length < 2 ? "" : matches.length ? `${mi >= 0 ? `${mi + 1}/` : ""}${matches.length}` : "none"}</span>
        </div>
        <div className="chips" role="group" aria-label="What the graph shows">
          <button className="chip sup" aria-pressed={sup} onClick={() => setSup(v => !v)}><span className="swatch s" />Support</button>
          <button className="chip att" aria-pressed={att} onClick={() => setAtt(v => !v)}><span className="swatch a" />Attack</button>
          <button className="chip" aria-pressed={iso} onClick={() => setIso(v => !v)} title="Arguments without any relation">Isolated</button>
          <button className="chip" aria-pressed={withAuthors} onClick={toggleAuthors} title={withAuthors ? "Hide the authors' replies" : "Show the authors' replies"}>
            <span className="swatch auth" />Authors
          </button>
          {(["str", "weak"] as const).map(k => (
            <button key={k} className="chip" aria-pressed={!hidePol.includes(k)} onClick={() => togglePol(k)}
              title={k === "str" ? "Arguments in the Strengths section of a review" : "Every other argument of the reviewers: weaknesses, questions, later replies"}>
              <span className={`swatch pol-${k}`} />{k === "str" ? "Strengths" : "Weaknesses"}
            </button>
          ))}
          {hasMeta && (
            <button className="chip" aria-pressed={withMeta} onClick={toggleMeta}
              title={withMeta ? "Leave out the graph of the meta-review: Acceptance becomes the mean of the reviewers" : "Show the graph of the meta-review"}>
              <span className="swatch meta" />Meta-review
            </button>
          )}
        </div>
        <ThreadMenu paper={paper} hidden={hidden} onChange={changeHidden} withAuthors={withAuthors} onAuthors={toggleAuthors} />
        <label className="field">On click
          <select value={focus} onChange={e => { setFocus(e.target.value as FocusMode); pendingView.current = "center"; }}>
            <option value="fade">highlight neighbours</option>
            <option value="near">show only neighbours</option>
            <option value="chain">show the whole chain</option>
            <option value="paths">chains one by one</option>
          </select>
        </label>
        <label className="field">Colours
          <select value={colorBy} onChange={e => setColorBy(e.target.value as ColorBy)}>
            <option value="role">by role</option>
            <option value="polarity">strengths / weaknesses</option>
          </select>
        </label>
        <div className="gbtns">
          <span className="btn-group">
            <button className="icon-only" onClick={() => zoomBy(1 / 1.3)} title="Zoom out  ( − )" aria-label="Zoom out"><Icon name="minus" /></button>
            <button className="icon-only" onClick={() => zoomBy(1.3)} title="Zoom in  ( + )" aria-label="Zoom in"><Icon name="plus" /></button>
            <button className="icon-only" onClick={fit} title="Fit to view  ( F )" aria-label="Fit to view"><Icon name="fit" /></button>
          </span>
          <span className="gsep" aria-hidden="true" />
          <button className="icon-only" onClick={() => setResetKey(k => k + 1)} title="Put the dragged nodes back in place" aria-label="Reset the layout"><Icon name="reset" /></button>
          <button aria-pressed={adv} onClick={() => setAdv(v => !v)} title="Argumentation semantics and export"><Icon name="graph" />Reasoning</button>
          {adv && <SemanticsMenu paper={paper} g={g} col={apxCol} scoreCols={scoreCols} meta={metaScore} aspW={aspW} onAspW={setAspW} hiddenThreads={hidden} active={!!sem} onResult={showSem} onClear={clearSem} />}
          {adv && <button className="primary-tint" onClick={exportApx} title={`Download the graph as ${apxName}`}><Icon name="download" />Export .apx</button>}
          <span className="gsep" aria-hidden="true" />
          <button className="icon-only" aria-pressed={panel} onClick={() => setPanel(p => !p)} title="Show or hide the side panel  ( P )" aria-label="Side panel"><Icon name="panel" /></button>
          <button className="icon-only" onClick={fullscreen} title="Full screen" aria-label="Full screen"><Icon name="expand" /></button>
        </div>
      </div>
      <div className={`graph-wrap${panel ? "" : " nopanel"}`}>
        <div className="cybox">
          <div className="cy" ref={box} role="img" aria-label={`Argument graph of ${paper.title}`} />
          <TooltipLayer ref={tipLayer} paper={paper} g={g} scoreCol={scoreCol} scoreCols={scoreCols} metaScore={metaScore} aspW={aspW} sem={sem} labIdx={labIdx} top={topValues} />
          {sem && <SemLegend sem={sem} labIdx={labIdx} onLab={setLabIdx} onClear={clearSem} busy={semBusy} />}
          <Legend paper={paper} g={g} colorBy={colorBy} withMeta={withMeta} withAuthors={withAuthors} scoreCol={scoreCol}
            semName={sem ? semLabel(sem.settings.family === "gradual" ? sem.settings.grad : sem.settings.ext) : null}
            semW={sem?.strength ? semLabel(sem.settings.grad) : null}
            active={hiPinned} onToggle={toggleHi} onHover={setHiHover} />
        </div>
        {panel && (
          <aside className="gpanel">
            <GraphPanel
              paper={paper} g={g} withMeta={withMeta} withAuthors={withAuthors} top={topValues} hiddenThreads={hidden} hidePol={hidePol} aspW={aspW} sem={sem} sel={sel} edgeSel={edgeSel} back={hist[hist.length - 1] ?? null} scoreCols={scoreCols}
              hiClass={hiPinned} onToggleClass={toggleHi}
              onSelect={nid => selectNode(nid, true)} onBack={goBack} onShowInText={onShowInText} onHoverEdge={hoverEdge}
              chains={chains} pinned={pinned}
              onHoverChain={setHoverChain}
              onPinChain={r => setPinned(p => (p && p.dir === r.dir && p.i === r.i ? null : r))}
              onStepChain={stepChain}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

interface LegendProps {
  paper: Paper;
  g: GraphIndex;
  colorBy: ColorBy;
  withMeta: boolean;
  withAuthors: boolean;
  scoreCol: string;
  /** name of the semantics whose colours the nodes have (any family), or null */
  semName: string | null;
  /** name of the gradual semantics whose updated weights are written in the nodes */
  semW: string | null;
  active: NodeClass | null;
  onToggle: (k: NodeClass) => void;
  onHover: (k: NodeClass | null) => void;
}

/** Legend of the node classes: hover a class to preview it in the graph, click to keep it highlighted (Esc clears). */
function Legend({ paper, g, colorBy, withMeta, withAuthors, scoreCol, semName, semW, active, onToggle, onHover }: LegendProps) {
  const [open, setOpen] = usePref("g-legend", true);
  // with a semantics applied the fill of the nodes takes its colours, and the role stays on the border
  const item = (k: NodeClass, dot: string, label: ReactNode, n: number | null, title: string) => (
    <button key={k} className="lg-item" aria-pressed={active === k} title={title}
      onClick={() => onToggle(k)} onMouseEnter={() => onHover(k)} onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(k)} onBlur={() => onHover(null)}>
      {dot && <span className={`dot ${dot}`} />}{label}{n != null && <span className="lg-n">{n}</span>}
    </button>
  );
  const roleCount = (kind: string) => Object.values(g.node).filter(x => x.kind === kind && !x.leak).length;
  const polCount = (k: Polarity) => Object.values(g.node).filter(x => x.kind === "rev" && polarityOf(paper, x.id) === k).length;
  return (
    <div className={`glegend${open ? "" : " closed"}`}>
      <div className="lg-head">
        <b>{colorBy === "polarity" ? "Strengths and weaknesses" : "Roles"}</b>
        {open && <span className="muted">hover to highlight · click to pin</span>}
        <button className="lg-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}
          title={open ? "Collapse the legend" : "Expand the legend"} aria-label={open ? "Collapse the legend" : "Expand the legend"}><Icon name="chevron" size={14} /></button>
      </div>
      {open && (
        <>
          {colorBy === "polarity" ? (
            <div className="lg-groups">
              <div className="lg-group">
                {item("pol-str", "pol-str", "Strengths", polCount("str"), "Arguments in the Strengths section of a review")}
                {item("pol-weak", "pol-weak", "Weaknesses", polCount("weak"), "Every other argument of the reviewers: weaknesses, questions, summary and later replies")}
              </div>
            </div>
          ) : (
            <div className="lg-groups">
              <div className="lg-group">
                {item("rev", "rev", "Reviewer", roleCount("rev"), "Arguments of the reviewers (reviews and replies)")}
                {withAuthors && item("auth", "auth", "Authors", roleCount("auth"), "Arguments in the authors' replies")}
                {withMeta && paper.metareview && item("meta", "meta", "Meta-review", roleCount("meta"), "Arguments of the meta-review (area chair)")}
              </div>
            </div>
          )}
          <div className="lg-foot">
            {semName ? (
              <span>fill: <b>{semName}</b> <span className="sem-mini" style={{ background: SEM_GRADIENT }} aria-hidden="true" />
                <span className="muted"> 0 → 1</span> · border: whose argument</span>
            ) : (
              <>
                <span><span className="dot asp" /> criterion</span>
                <span><span className="dot stance" /> mean of what is below</span>
              </>
            )}
            {scoreCol && <span className="muted">number: {semW ? `final strength (${semW})` : `annotated strength; in criteria and means, the final value (${EVAL_SEMANTICS})`}</span>}
            <span className="muted">arrows: <span className="sup">support</span> · <span className="att">attack</span> · dashed: same message</span>
          </div>
        </>
      )}
    </div>
  );
}

interface TooltipHandle {
  show: (tip: Tip) => void;
  hide: () => void;
}

/** Holds the tooltip state on its own, so that showing and hiding it re-renders only the tooltip. */
interface TipData {
  paper: Paper; g: GraphIndex; scoreCol: string; scoreCols: string[]; metaScore: MetaScore; aspW: AspectWeights; sem: SemResult | null; labIdx: number;
  top: Record<string, number> | null;
}

const TooltipLayer = forwardRef<TooltipHandle, TipData>(
  function TooltipLayer(props, ref) {
    const [tip, setTip] = useState<Tip | null>(null);
    useImperativeHandle(ref, () => ({ show: setTip, hide: () => setTip(null) }), []);
    return tip ? <Tooltip tip={tip} {...props} /> : null;
  });

function Tooltip({ tip, paper, g, scoreCol, scoreCols, metaScore, aspW, sem, labIdx, top }: TipData & { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null);
  const [xy, setXy] = useState({ x: tip.pos.x + 16, y: tip.pos.y + 16 });
  // keep the tooltip inside the canvas
  useLayoutEffect(() => {
    const el = ref.current, parent = el?.parentElement;
    if (!el || !parent) return;
    let x = tip.pos.x + 16, y = tip.pos.y + 16;
    if (x + el.offsetWidth > parent.clientWidth - 8) x = Math.max(8, tip.pos.x - el.offsetWidth - 16);
    if (y + el.offsetHeight > parent.clientHeight - 8) y = Math.max(8, tip.pos.y - el.offsetHeight - 16);
    setXy({ x, y });
  }, [tip]);
  const cut = (s: string, k: number) => (s.length > k ? `${s.slice(0, k)}…` : s);
  let body;
  if (tip.isNode) {
    const n = g.node[tip.id];
    if (!n) return null;
    const isMean = n.kind === "stance" || n.kind === "dec", fin = isMean || n.kind === "asp" ? top?.[n.id] : null;
    const v = scoreCol && !sem && !isMean ? scoreOf(paper, n.id, scoreCol, scoreCols, metaScore, aspW) : null;
    const vcol = scoreColOf(paper, n.id, scoreCol, metaScore);
    body = (
      <>
        <div className="tip-head"><code>{n.label}</code><span className="muted">{n.who}</span>
          {v != null && <span className="muted">· {vcol ? "strength" : "starts at"} <b>{fmtScore(v)}</b></span>}
          {fin != null && (!sem || isMean) && <span className="muted">· {isMean ? "value" : "ends at"} <b>{fin.toFixed(2)}</b></span>}</div>
        {sem && !isMean && <SemTipRow sem={sem} labIdx={labIdx} nid={n.id} paper={paper} scoreCols={scoreCols} />}
        {n.text && <div>{cut(n.text, 280)}</div>}
        {!isMean && <div className="muted">{(g.out[n.id] ?? []).length} outgoing · {(g.inc[n.id] ?? []).length} incoming</div>}
      </>
    );
  } else {
    const e = g.byId[tip.id];
    if (!e) return null;
    const s = g.node[e.s], t = g.node[e.t];
    body = (
      <>
        <div className="tip-head"><code>{s.label}</code><span className={`rl ${e.l}`}>{REL[e.l][0]}</span><code>{t.label}</code></div>
        {s.text && <div className="muted">{cut(s.text, 150)}</div>}
        {t.text && <div>{cut(t.text, 150)}</div>}
      </>
    );
  }
  return <div className="gtip" ref={ref} style={{ left: xy.x, top: xy.y }}>{body}</div>;
}

/**
 * Semantics of a node in the tooltip: the base score (initial weight of the computation, from the score column used)
 * and the updated weight with the change, or the label of the labeling shown.
 */
function SemTipRow({ sem, labIdx, nid, paper, scoreCols }: { sem: SemResult; labIdx: number; nid: string; paper: Paper; scoreCols: string[] }) {
  const name = semLabel(sem.settings.family === "gradual" ? sem.settings.grad : sem.settings.ext);
  const base = sem.col ? scoreOf(paper, nid, sem.col, scoreCols, sem.meta, sem.aspects) : null;
  const bcol = scoreColOf(paper, nid, sem.col, sem.meta);
  const baseCell = (
    <span className="sem-base">
      <span className="muted">{bcol ? scoreName(bcol) : sem.col ? "fixed weight" : "base"}</span>{" "}
      <b>{base != null ? fmtScore(base) : "–"}</b>
      {base == null && sem.strength && <span className="muted"> (weight 0)</span>}
    </span>
  );
  if (sem.strength) {
    const v = sem.strength[nid];
    const d = v != null ? v - (base ?? 0) : null;
    return (
      <div className="sem-tip">
        {baseCell}
        <span className="muted" aria-hidden="true">→</span>
        <span><span className="muted">{name}</span>{" "}
          {v == null ? "–" : <span className="sem-val" style={semStyle(v)}>{fmtScore(v)}</span>}
          {d != null && Math.abs(d) >= 0.0005 && <span className="muted"> ({d > 0 ? "+" : "−"}{fmtScore(Math.abs(+d.toFixed(3)))})</span>}
        </span>
      </div>
    );
  }
  const l: Label | undefined = sem.labelings?.[labIdx]?.[nid];
  return (
    <div className="sem-tip">
      {baseCell}
      <span className="muted" aria-hidden="true">·</span>
      <span><span className="muted">{name}</span>{" "}
        {l ? <span className="sem-val" style={semStyle(LABEL_VALUE[l])}>{LABEL_NAME[l]}</span> : "–"}</span>
    </div>
  );
}

const semStyle = (v: number) => { const c = semColor(v); return { background: c.bg, color: c.ink, borderColor: c.border }; };

/**
 * Legend of the semantics computed, at the top left of the canvas: the scale of the colours (gradual) or the three
 * labels with the labeling shown and the arrows to go through the others (extension-based).
 */
function SemLegend({ sem, labIdx, onLab, onClear, busy }: {
  sem: SemResult; labIdx: number; onLab: (i: number) => void; onClear: () => void; busy: boolean;
}) {
  const st = sem.settings;
  const gradual = !!sem.strength;
  const n = sem.labelings?.length ?? 0;
  const counts = gradual ? null : Object.values(sem.labelings?.[labIdx] ?? {}).reduce<Record<Label, number>>(
    (c, l) => ({ ...c, [l]: c[l] + 1 }), { in: 0, un: 0, ou: 0 });
  // reducible as the legend at the bottom: closed, only the name of the semantics remains
  const [open, setOpen] = usePref("g-semlegend", true);
  return (
    <div className={`gsemlegend${open ? "" : " closed"}`}>
      <div className="lg-head">
        <b>{semLabel(gradual ? st.grad : st.ext)}</b>
        {open && <span className="muted">
          {gradual
            ? [`ε ${st.epsilon}`, usesParams(st.grad) && PARAMS_LABEL[st.params], usesGamma(st.grad) && `γ ${st.gamma}`, sem.col ? `weights: ${scoreName(sem.col)}` : "weights 0"].filter(Boolean).join(" · ")
            : n > 1 ? `labelling ${labIdx + 1} of ${n}` : "1 labelling"}
        </span>}
        {!gradual && n > 1 && (
          <span className="chain-nav">
            <button className="btn" onClick={() => onLab((labIdx - 1 + n) % n)} title="Previous labelling" aria-label="Previous labelling"><Icon name="back" size={14} /></button>
            <button className="btn" onClick={() => onLab((labIdx + 1) % n)} title="Next labelling" aria-label="Next labelling"><Icon name="back" size={14} className="flip" /></button>
          </span>
        )}
        {busy && <span className="spin sem-spin" title="Recomputing on the changed graph…" />}
        <button className="lg-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}
          title={open ? "Collapse the semantics box" : "Expand the semantics box"}
          aria-label={open ? "Collapse the semantics box" : "Expand the semantics box"}><Icon name="chevron" size={14} /></button>
        <button className="lg-toggle" onClick={onClear} title="Remove the colours of the semantics" aria-label="Remove the colours of the semantics">×</button>
      </div>
      {open && (gradual ? (
        <div className="sem-scale">
          <span className="sem-bar" style={{ background: SEM_GRADIENT }} />
          <span className="sem-ticks muted"><span>0</span><span>0.5</span><span>1</span></span>
        </div>
      ) : (
        <div className="sem-labs">
          {(["in", "un", "ou"] as Label[]).map(l => (
            <span key={l}><span className="dot" style={{ background: semColor(LABEL_VALUE[l]).bg }} />{LABEL_NAME[l]} <span className="lg-n">{counts?.[l]}</span></span>
          ))}
        </div>
      ))}
      {sem.converged === false && (
        <div className="sem-warn">No convergence after {sem.iterations} iterations (epsilon {st.epsilon}): values of the last iteration.</div>
      )}
      {open && sem.missing > 0 && <div className="muted">{sem.missing} nodes without a score: weight 0</div>}
    </div>
  );
}


/**
 * Menu Thread of the graph toolbar: one check per reviewer thread. A thread unchecked is left out of the graph, of the
 * semantics and of the export, to see what that reviewer weighs on the decision; "only this" keeps one alone.
 */
function ThreadMenu({ paper, hidden, onChange, withAuthors, onAuthors }: {
  paper: Paper; hidden: number[]; onChange: (h: number[]) => void; withAuthors: boolean; onAuthors: () => void;
}) {
  const threads = graphThreads(paper);
  const shown = threads.filter(t => !hidden.includes(t.i));
  const name = (n: string) => n.replace(/_/g, " ");
  const label = !hidden.length ? "all" : shown.length === 1 ? name(shown[0].name) : `${shown.length} of ${threads.length}`;
  const toggle = (i: number) => onChange(hidden.includes(i) ? hidden.filter(x => x !== i) : [...hidden, i]);
  return (
    <span className="field thread-field">Threads
      <Menu align="left" title="Reviewers in the graph: leave one out to see how much they weigh"
        label={<>{label}<Icon name="chevron" size={14} /></>}>
        <div className="menu-section">Reviewers in the graph</div>
        {threads.map(t => (
          <div key={t.i} className="thread-row">
            <label className="menu-check">
              <input type="checkbox" checked={!hidden.includes(t.i)} onChange={() => toggle(t.i)} />
              <span className="menu-item-text"><span>{name(t.name)}</span></span>
            </label>
            <button className="link-btn" onClick={() => onChange(threads.filter(x => x.i !== t.i).map(x => x.i))}>only this</button>
          </div>
        ))}
        <label className="menu-check thread-whole">
          <input type="checkbox" checked={withAuthors} onChange={onAuthors} />
          <span className="menu-item-text">
            <span>Include the authors' replies</span>
          </span>
        </label>
        <div className="thread-foot">
          <span className="muted">Reviewers left out also leave the semantics and the export.</span>
          <button className="link-btn" onClick={() => onChange([])} disabled={!hidden.length}>Show all</button>
        </div>
      </Menu>
    </span>
  );
}
