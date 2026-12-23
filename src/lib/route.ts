import type { MouseEvent } from "react";
import { ROLES, type Role } from "./roles";

/**
 * Routes of the site, in the hash (static hosting, no server rewrites):
 *   #/                                      choice of the venue
 *   #/2026                                  papers of ICLR 2026
 *   #/2026/<paper id>                       choice of the perspective
 *   #/2026/<paper id>/author                the discussion replayed as its authors (first view of every perspective)
 *   #/2026/<paper id>/reviewer              ... as all the reviewers
 *   #/2026/<paper id>/reviewer-2/graph      ... as the reviewer of thread 2, graph view
 *   #/2026/<paper id>/external              the whole discussion replayed from outside
 *   #/2026/<paper id>/external-2            ... only the thread of that reviewer
 *   #/2026/<paper id>/external-meta         ... only the meta-review
 */
export type View = "replay" | "overview" | "text" | "graph";
/** The page with the full graph (cytoscape). false: out of the menu, no link leads to it, its old addresses open the replay. */
export const GRAPH_PAGE = false;
export const YEARS = ["2025", "2026", "2027"] as const;
export type Year = (typeof YEARS)[number];

const SEGMENT: Record<View, string> = { replay: "replay", overview: "overview", text: "discussion", graph: "graph" };
/** The view a perspective opens on: left out of the address. */
const FIRST: View = "replay";
/** Thread number of the meta-review in the replay. */
export const META_THREAD = -1;

export interface Route { year: Year | null; paper: string | null; role: Role | null; reviewer: number | null; view: View }

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function readRoute(): Route {
  const [year = "", paper = "", who = "", seg = ""] = location.hash.replace(/^#\/?/, "").split("/").map(decode);
  const [slug, n] = who.split("-");
  const role = ROLES.find(r => r.slug === slug)?.id ?? null;
  const view = (Object.keys(SEGMENT) as View[]).find(v => SEGMENT[v] === seg && (GRAPH_PAGE || v !== "graph")) ?? FIRST;
  return {
    year: YEARS.find(y => y === year) ?? null,
    paper: paper || null,
    role,
    reviewer: n && /^\d+$/.test(n) ? Number(n) : n === "meta" ? META_THREAD : null,
    view,
  };
}

export function hrefOf(r: Partial<Route>): string {
  if (!r.year) return "#/";
  if (!r.paper) return `#/${r.year}`;
  const base = `#/${r.year}/${encodeURIComponent(r.paper)}`;
  if (!r.role) return base;
  const slug = ROLES.find(x => x.id === r.role)!.slug + (r.reviewer != null ? `-${r.reviewer === META_THREAD ? "meta" : r.reviewer}` : "");
  return `${base}/${slug}${r.view && r.view !== FIRST ? `/${SEGMENT[r.view]}` : ""}`;
}

export const go = (r: Partial<Route>) => { location.hash = hrefOf(r); };

/** Plain click handled in the page; Cmd / Ctrl / Shift or middle click left to the browser (new tab). */
export function onRouteClick(e: MouseEvent, act: () => void) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  act();
}
