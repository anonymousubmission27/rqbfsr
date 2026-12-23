// Format of the JSON written by python main.py --stage 5 and read by the viewer.
//
// { format: "rebuttal-viewer", version: 1, score_cols: ["base_score"], papers: [Paper, ...] }

export type Decision = "Accept" | "Reject";
/** The one word shown for an outcome, predicted or decided. */
export const outcomeWord = (accepted: boolean) => (accepted ? "Accept" : "Reject");
export type Speaker = "reviewer" | "author";
export type RelationLabel = "s" | "a"; // support | attack
export type EdgeKind = "thread" | "metareview_aspect" | "review_aspect"
  // a leakage of the meta-review (a passage that reveals the verdict) -> the criteria
  | "leakage_aspect";

export interface Message {
  message_id?: string;
  /** Id of the message in the graph: node ids are "<tid>__ACk". */
  tid: string;
  /** 0 for the review, then 1, 2, ... in time order. */
  turn: number;
  id_turno: number;
  speaker: Speaker;
  area_chair?: boolean;
  /** Original text with the <ACi>...</ACi> tags of the argumentative components. */
  text: string;
  /** Optional label for messages that are not part of a review thread (e.g. general comments). */
  who?: string;
  // OpenReview metadata (optional, see stage 5 in main.py)
  note_id?: string;
  /** id of the note this one answers (the paper id for top-level notes) */
  reply_to?: string | null;
  /** ISO date */
  date?: string | null;
  /** e.g. "Reviewer_ivZq", "Authors", "Area_Chair_GJ3S" */
  signature?: string;
  title?: string | null;
  note_type?: string;
  /** scores of an official review: soundness, presentation, contribution, rating, confidence */
  review_scores?: Record<string, number | string> | null;
  /** fields of the review form in the OpenReview order (summary, soundness, ..., code_of_conduct) */
  field_order?: string[];
  /** fields of the review that are not in the text (scores, ethics flag, code of conduct) */
  extra_fields?: Record<string, number | string>;
}

export interface Thread {
  i: number;
  name: string;
  /** false for threads that are not a review (e.g. the authors' general comments). */
  review: boolean;
  /** false for threads shown only in the text view. */
  graph: boolean;
  /** [rating before the discussion, rating after]; either may be null. */
  rating: [number | null, number | null];
  messages: Message[];
}

export interface MetaReview {
  message_id?: string;
  tid: string;
  text: string;
  segmented?: boolean;
  /** the text with the leakage spans wrapped in "[leakage]...[leakage]" (in the order of `leakage`) */
  leakage_text?: string;
  /** passages that leak the decision of the area chair: nodes "<tid>__L<k>" linked to the criteria */
  leakage?: Leakage[];
  note_id?: string;
  date?: string | null;
  signature?: string;
}

export interface Leakage {
  /** node id, "<tid>__L<k>" */
  id: string;
  /** the spans joined by " […] " */
  text: string;
  /** the passages of the leakage, in the order of their "[leakage]" markers in leakage_text (absent: one) */
  spans?: string[];
  polarity: "accept" | "reject";
  /** initial weight (1 explicit, 0.5 hedged) */
  weight: number;
}

export interface DecisionNote {
  note_id?: string;
  date?: string | null;
  signature?: string;
  decision?: string;
  text?: string;
}

/** [source node, target node, label, kind] */
export type RawEdge = [string, string, RelationLabel, EdgeKind];

export interface Paper {
  /** edition ("2026"), set when the paper is loaded */
  year?: string;
  paper_id: string;
  title?: string;
  decision: Decision;
  conference?: string;
  metareview: MetaReview | null;
  threads: Thread[];
  edges: RawEdge[];
  /** node id -> one value per score column */
  scores?: Record<string, number[]>;
  /** node id -> label of the "classification" score (critical, major, ...), for the arguments that have one */
  score_labels?: Record<string, string>;
  /** node id -> aspect of a reviewer argument (see ASPECT_INFO) */
  aspects?: Record<string, string>;
  /** argument of a reviewer -> criteria of that reviewer */
  review_criteria?: RawEdge[];
  // OpenReview metadata of the submission (optional)
  abstract?: string;
  tldr?: string;
  keywords?: string[];
  venue?: string;
  primary_area?: string;
  date?: string | null;
  number?: number | null;
  decision_note?: DecisionNote | null;
  /** official scores of the reviews, also normalised to [0, 1] on the scales of the venue (normalized file) */
  official_scores?: OfficialScores | null;
  /** the paper's data is flagged as corrupted: shown in red in the paper list */
  corrupted?: boolean;
}

export interface OfficialScores {
  /** scale of each score, e.g. soundness [1, 4], rating [0, 10] */
  scales?: Record<string, [number, number]>;
  n_reviews?: number;
  /** one row per reviewer: the raw scores and "<score>_norm" */
  reviewers?: Record<string, number | string | null>[];
  /** mean of the normalised scores over the reviewers */
  mean_norm?: Record<string, number | null>;
  /** mean of the normalised soundness, presentation and contribution */
  aspects_mean_norm?: number | null;
}

export interface ViewerData {
  format?: string;
  version?: number;
  score_cols?: string[];
  papers: Paper[];
}

/** asp: a criterion of one thread; stance, dec: not arguments but means (stance of a thread, mean of the reviewers, Acceptance) */
export type NodeKind = "rev" | "auth" | "meta" | "asp" | "stance" | "dec";

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** thread number, "META" for the graph of the meta-review, "ALL" for what is above the threads */
  thread: number | string;
  turn: number;
  who: string;
  text: string;
  ac?: string;
  tid?: string;
  speaker?: Speaker;
  /** which criterion (kind "asp") */
  crit?: string;
  /** a leakage of the meta-review: the decision it leaks and its weight */
  leak?: { polarity: "accept" | "reject"; weight: number };
}

export interface GraphEdge {
  id: string;
  s: string;
  t: string;
  l: RelationLabel;
  k: EdgeKind;
  /** source and target in the same message */
  intra: boolean;
}

/** Weighted mean above the threads: t is the mean of its sources s with weights w (not a relation between arguments). */
export interface MeanLink { s: string; t: string; w: number }

export interface GraphIndex {
  node: Record<string, GraphNode>;
  out: Record<string, GraphEdge[]>;
  inc: Record<string, GraphEdge[]>;
  edges: GraphEdge[];
  byId: Record<string, GraphEdge>;
  means: MeanLink[];
  warnings: string[];
}

export interface LoadedData {
  papers: Paper[];
  scoreCols: string[];
  errors: string[];
  source: string;
}

/** fade: highlight the neighbours · near: neighbours only · chain: the whole chain · paths: the chains one by one */
export type FocusMode = "fade" | "near" | "chain" | "paths";

/** How the graph nodes are coloured: by the role of the author, or by the aspect of the reviewer arguments. */
export type ColorBy = "role" | "polarity";

/**
 * Class of nodes highlighted from the legend: "x-<aspect>", "c-<criterion>" (every aspect of a criterion,
 * "c-none" for the aspects without one) or a role "rev" | "auth" | "meta".
 */
export type NodeClass = string;

export interface GraphFilters {
  sup: boolean;
  att: boolean;
  iso: boolean;
  /** "all" or the thread number as a string */
  thread: string;
  focus: FocusMode;
}
