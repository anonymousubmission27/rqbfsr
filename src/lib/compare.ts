// Official scores of the reviewers set against the semantics (dialog "Compare" of the semantics menu): the rating stands
// for Acceptance, the three sub-scores for the three criteria (informativeness takes the place of contribution in the
// ICLR 2027 form). Rescaled to [0, 1] on the scale of the review form of the edition.

import { formOf, scoreNumber } from "./forum";
import { ASPECTS, reviewThreads } from "./model";
import type { Paper } from "./types";

export const REVIEW_KEYS = ["rating", "soundness", "presentation", "contribution"] as const;
export type ReviewKey = (typeof REVIEW_KEYS)[number];

/** Columns of the comparison tables: a fixed node of the graph and the official score of the reviewers for it. */
export const COMPARE_COLS: { node: string; key: ReviewKey }[] = [
  { node: "Acceptance", key: "rating" },
  ...ASPECTS.map(a => ({ node: a, key: a.toLowerCase() as ReviewKey })),
];
type Values = Record<ReviewKey, number | null>;

export interface ReviewerScore {
  name: string;
  raw: Values;
  norm: Values;
}

export interface ReviewerMeans {
  /** reviewers counted (those shown in the graph) */
  reviewers: ReviewerScore[];
  /** mean of the normalised scores over the reviewers counted */
  mean: Values;
  /** [min, max] of each score in the review form */
  scales: Partial<Record<ReviewKey, [number, number]>>;
}

/** The reviewers of a paper with the scores of their reviews. */
function rawReviewers(p: Paper): { name: string; raw: Values }[] {
  return reviewThreads(p).map(t => {
    const s = t.messages[0].review_scores ?? {};
    return { name: t.name, raw: Object.fromEntries(REVIEW_KEYS.map(k =>
      [k, scoreNumber(s[k] ?? (k === "contribution" ? s.informativeness : null)) ?? (k === "rating" ? t.rating?.[1] ?? null : null)])) as Values };
  });
}

const mean = (vs: (number | null)[]): number | null => {
  const xs = vs.filter((v): v is number => v != null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};

/**
 * Normalised scores of the reviewers of a paper and their mean, without the reviewers whose threads are hidden in the
 * graph (hidden: thread names, e.g. "Reviewer_ivZq").
 */
export function reviewerMeans(p: Paper, hidden: ReadonlySet<string>): ReviewerMeans {
  const all = rawReviewers(p);
  const form = formOf(p);
  const scales: ReviewerMeans["scales"] = {};
  for (const k of REVIEW_KEYS) {
    const s = form.find(x => x.key === k) ?? (k === "contribution" ? form.find(x => x.key === "informativeness") : undefined);
    if (s) scales[k] = [s.min, s.max];
  }
  const norm = (k: ReviewKey, v: number | null): number | null => {
    const s = scales[k];
    return v == null || !s || s[1] === s[0] ? null : (v - s[0]) / (s[1] - s[0]);
  };
  const reviewers = all.filter(r => !hidden.has(r.name)).map(r => ({
    name: r.name,
    raw: r.raw,
    norm: Object.fromEntries(REVIEW_KEYS.map(k => [k, norm(k, r.raw[k])])) as Values,
  }));
  return {
    reviewers,
    mean: Object.fromEntries(REVIEW_KEYS.map(k => [k, mean(reviewers.map(r => r.norm[k]))])) as Values,
    scales,
  };
}

/** One reviewer in the detail of a mean: original score, its normalisation (null without a scale) and the value. */
export interface DetailRow { name: string; raw: number | null; formula: string | null; norm: number | null }
export interface ReviewerDetail {
  key: ReviewKey;
  /** [min, max] of the scale used for the normalisation */
  scale: [number, number] | null;
  rows: DetailRow[];
  /** the normalised values counted in the mean, their sum and the mean */
  values: number[];
  sum: number;
  mean: number | null;
}

/**
 * Detail of the mean of the reviewers for a score, for the hover cards: each reviewer's original value, its min-max
 * normalisation on the scale ((value - min) / (max - min)), then the sum and the mean.
 */
export function reviewerDetail(rev: ReviewerMeans, k: ReviewKey): ReviewerDetail {
  const scale = rev.scales[k] ?? null;
  const rows = rev.reviewers.map(r => ({
    name: r.name.replace(/^Reviewer_/, ""),
    raw: r.raw[k],
    formula: scale && r.raw[k] != null ? `(${r.raw[k]} − ${scale[0]}) / (${scale[1]} − ${scale[0]})` : null,
    norm: r.norm[k],
  }));
  const values = rows.map(r => r.norm).filter((v): v is number => v != null);
  const sum = values.reduce((a, b) => a + b, 0);
  return { key: k, scale, rows, values, sum, mean: values.length ? sum / values.length : null };
}
