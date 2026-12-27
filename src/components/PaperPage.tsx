import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import type { FlashRequest } from "../App";
import { graphIndex, reviewThreads } from "../lib/model";
import { ROLES } from "../lib/roles";
import { GRAPH_PAGE, go, hrefOf, onRouteClick, type Route, type View, type Year } from "../lib/route";
import type { Role } from "../lib/roles";
import type { Paper } from "../lib/types";
import ErrorBoundary from "./ErrorBoundary";
import RoleIcon from "./RoleIcon";
import ReplayView from "./ReplayView";
import RoleView from "./RoleView";
import SourceNote from "./SourceNote";
import TextView from "./TextView";

// the graph view (with cytoscape, most of the bundle) is loaded only when it is first opened
const GraphView = GRAPH_PAGE ? lazy(() => import("./GraphView")) : null;
const VIEWS: [View, string][] = [["replay", "Replay"], ["overview", "Overview"], ["text", "Discussion"], ...(GRAPH_PAGE ? [["graph", "Graph"] as [View, string]] : [])];
const COLS = ["argument"];

/** A paper seen by a role: the replay, its overview, the discussion and (see GRAPH_PAGE) the graph, opened on what concerns that role. */
export default function PaperPage({ route, year, role, paper, dark }: { route: Route; year: Year; role: Role; paper: Paper; dark: boolean }) {
  const reviews = useMemo(() => reviewThreads(paper), [paper]);
  /** the reviewer whose eyes are used; null: all of them, or another perspective */
  const reviewer = role === "reviewer" && reviews.some(t => t.i === route.reviewer) ? route.reviewer : null;
  const here: Partial<Route> = { year, paper: paper.paper_id, role, reviewer: role === "reviewer" ? reviewer : route.reviewer, view: route.view };
  // the program chair has yet to decide: the decision is covered until asked
  const [revealed, setRevealed] = useState(false);
  const covered = role === "chair" && !revealed;
  // the discussion: without the decision while it is covered; for the meta-reviewer, the meta-review alone
  const shownPaper = useMemo(() => (covered ? { ...paper, decision_note: null } : role === "meta" ? { ...paper, threads: [], decision_note: null } : paper), [paper, covered, role]);
  const [sel, setSel] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashRequest | null>(null);

  const to = (x: Partial<Route>) => go({ ...here, ...x });
  const openGraph = GRAPH_PAGE ? (nid: string) => { setSel(nid); to({ view: "graph" }); } : undefined;
  const openText = (nid: string) => { setFlash(f => ({ nid, n: (f?.n ?? 0) + 1 })); to({ view: "text" }); };
  const clearFlash = useCallback(() => setFlash(null), []);
  const scope = `${role}|${reviewer}|${covered}`;
  const preset = useMemo(() => ({
    authors: true,
    meta: role !== "author",
    hidden: role === "meta" ? reviews.map(t => t.i) : reviewer != null ? paper.threads.filter(t => t.review && t.i !== reviewer).map(t => t.i) : [],
  }), [role, reviewer, reviews, paper]);

  return (
    <main className={`screen paper-screen${route.view === "graph" || route.view === "replay" ? " fill" : ""}`}>
      <div className="paper-bar">
        <div className="role-tabs" role="group" aria-label="Perspective">
          {ROLES.filter(r => r.id !== "meta" || paper.metareview).map(r => (
            <a key={r.id} className={r.swatch} href={hrefOf({ ...here, role: r.id, reviewer: null, view: route.view })} aria-current={r.id === role ? "true" : undefined}>
              <RoleIcon role={r} />{r.name}
            </a>
          ))}
        </div>
        <div className="view-switch" role="group" aria-label="View">
          {VIEWS.map(([v, l]) => (
            <a key={v} href={hrefOf({ ...here, view: v })} aria-current={v === route.view ? "true" : undefined}
              onClick={e => onRouteClick(e, () => to({ view: v }))}>{l}</a>
          ))}
        </div>
      </div>
      <ErrorBoundary what="this view" resetKey={`${scope}|${route.view}`}>
        {route.view === "replay" ? (
          <ReplayView paper={paper} role={role} thread={here.reviewer ?? null} hrefThread={i => hrefOf({ ...here, reviewer: i })}
            onReveal={() => setRevealed(true)} />
        ) : route.view === "overview" ? (
          <RoleView key={scope} role={role} paper={paper} reviewer={reviewer} covered={covered} onReveal={() => setRevealed(true)}
            hrefReviewer={i => hrefOf({ ...here, reviewer: i })} onText={openText} onGraph={openGraph} />
        ) : route.view === "text" ? (
          <div className="text-page">
            <h1 className="page-title">{paper.title}</h1>
            {covered && <Covered onReveal={() => setRevealed(true)} />}
            <TextView key={scope} paper={shownPaper} g={graphIndex(shownPaper)} scoreCol="argument" scoreCols={COLS} metaScore="argument"
              initialFilter={reviewer != null ? String(reviewer) : "all"} onOpenNode={openGraph} flash={flash} onFlashDone={clearFlash} />
            <SourceNote id={paper.paper_id} />
          </div>
        ) : GraphView && (
          <div className="graph-page">
            <Suspense fallback={<div className="load-state muted">Loading the graph…</div>}>
              <GraphView key={scope} paper={paper} scoreCol="argument" scoreCols={COLS} metaScore="argument" preset={preset}
                sel={sel} onSel={setSel} onShowInText={openText} dark={dark} />
            </Suspense>
          </div>
        )}
      </ErrorBoundary>
    </main>
  );
}

export function Covered({ onReveal }: { onReveal: () => void }) {
  return (
    <div className="covered">
      <span>The decision is covered: from here, it is still to be made.</span>
      <button className="btn" onClick={onReveal}>Show the decision</button>
    </div>
  );
}
