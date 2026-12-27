// Helpers of the forum view (notes as on OpenReview): dates, signatures, review scores, reply trees.

import type { Message, Thread } from "./types";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function fmtDate(iso: string | null | undefined, time = true): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : (time ? DATE_TIME : DATE).format(d);
}

export const dateValue = (iso: string | null | undefined): number => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? 0 : t;
};

/** "Reviewer_ivZq" -> "Reviewer ivZq", "Area_Chair_GJ3S" -> "Area Chair GJ3S", "Program_Chairs" -> "Program Chairs". */
export function prettySignature(sig: string | undefined | null): string {
  if (!sig) return "";
  return sig.replace(/_/g, " ");
}

/** The page of a paper on OpenReview: its ID is the one of the forum. */
export const openReviewUrl = (id: string): string => `https://openreview.net/forum?id=${encodeURIComponent(id)}`;

/** Where the removal of a discussion is requested: a new issue of the repository of the site, already filled in. */
const ISSUES = "https://github.com/anonymousubmission27/rqbfsr/issues/new";
export function removalUrl(id?: string): string {
  const body = [
    `Paper: ${id ? openReviewUrl(id) : "(link or ID on OpenReview)"}`,
    "To remove: the whole discussion / only the thread of Reviewer ____ (delete what does not apply)",
    "",
    "No reason is needed. This request is public and shows your GitHub account: do not write who you are in the discussion.",
  ].join("\n");
  return `${ISSUES}?title=${encodeURIComponent(`Removal request${id ? `: ${id}` : ""}`)}&body=${encodeURIComponent(body)}`;
}

export type Role = "reviewer" | "author" | "chair" | "pc";

export function roleOfMessage(m: Message): Role {
  if (m.area_chair || /Area_Chair/.test(m.signature ?? "")) return "chair";
  return m.speaker === "author" ? "author" : "reviewer";
}

export const INITIALS: Record<Role, string> = { reviewer: "R", author: "A", chair: "AC", pc: "PC" };

export interface ScoreInfo { key: string; label: string; min: number; max: number; names?: Record<number, string> }
const QUALITY = { 1: "poor", 2: "fair", 3: "good", 4: "excellent" };
const sub = (key: string, max: number, names?: Record<number, string>): ScoreInfo =>
  ({ key, label: key[0].toUpperCase() + key.slice(1), min: 1, max, names });
/** The scores of the review form of each edition, in the order shown: the scales changed every year. */
const FORMS: Record<string, ScoreInfo[]> = {
  "2025": [sub("soundness", 4, QUALITY), sub("presentation", 4, QUALITY), sub("contribution", 4, QUALITY),
    { key: "rating", label: "Rating", min: 1, max: 10, names: { 1: "strong reject", 3: "reject", 5: "marginally below", 6: "marginally above", 8: "accept", 10: "strong accept" } }, sub("confidence", 5)],
  "2026": [sub("soundness", 4, QUALITY), sub("presentation", 4, QUALITY), sub("contribution", 4, QUALITY),
    { key: "rating", label: "Rating", min: 0, max: 10, names: { 0: "strong reject", 2: "reject", 4: "marginally below", 6: "marginally above", 8: "accept", 10: "strong accept" } }, sub("confidence", 5)],
  "2027": [sub("soundness", 3), sub("presentation", 3), sub("informativeness", 3),
    { key: "rating", label: "Rating", min: 1, max: 4, names: { 1: "clear rejection", 2: "weak rejection", 3: "weak acceptance", 4: "clear acceptance" } }, sub("confidence", 4)],
};
export const formOfYear = (year: string | undefined): ScoreInfo[] => FORMS[year ?? ""] ?? FORMS["2026"];
export const formOf = (p: { year?: string }): ScoreInfo[] => formOfYear(p.year);
export const ratingScale = (year: string | undefined): ScoreInfo => formOfYear(year).find(s => s.key === "rating")!;

/** Numeric value of a score ("6: marginally above..." in older venues). */
export function scoreNumber(v: number | string | undefined | null): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const m = /^\s*(-?\d+(?:\.\d+)?)/.exec(v);
  return m ? Number(m[1]) : null;
}

export interface NoteNode {
  m: Message;
  children: NoteNode[];
}

/** The messages of a thread as a reply tree (reply_to), the review at the root; without metadata, a flat list. */
export function replyTree(t: Thread): NoteNode {
  const nodes = t.messages.map(m => ({ m, children: [] as NoteNode[] }));
  const root = nodes[0];
  const byId = new Map(nodes.filter(n => n.m.note_id).map(n => [n.m.note_id!, n]));
  for (const n of nodes.slice(1)) {
    const parent = (n.m.reply_to && byId.get(n.m.reply_to)) || root;
    (parent === n ? root : parent).children.push(n);
  }
  const sort = (n: NoteNode) => { n.children.sort((a, b) => dateValue(a.m.date) - dateValue(b.m.date) || a.m.turn - b.m.turn); n.children.forEach(sort); };
  sort(root);
  return root;
}

export const countNodes = (n: NoteNode): number => n.children.reduce((k, c) => k + 1 + countNodes(c), 0);
