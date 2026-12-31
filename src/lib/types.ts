export type Decision = "Accept" | "Reject";
export const outcomeWord = (accepted: boolean) => (accepted ? "Accept" : "Reject");
export type Speaker = "reviewer" | "author";
export type RelationLabel = "s" | "a";
export type EdgeKind = "thread" | "metareview_aspect" | "review_aspect"
  | "leakage_aspect";

export interface Message {
  message_id?: string;
  tid: string;
  turn: number;
  id_turno: number;
  speaker: Speaker;
  area_chair?: boolean;
  text: string;
  who?: string;
  note_id?: string;
  reply_to?: string | null;
  date?: string | null;
  signature?: string;
  title?: string | null;
  note_type?: string;
  review_scores?: Record<string, number | string> | null;
  field_order?: string[];
  extra_fields?: Record<string, number | string>;
}

export interface Thread {
  i: number;
  name: string;
  review: boolean;
  graph: boolean;
  rating: [number | null, number | null];
  messages: Message[];
}

export interface MetaReview {
  message_id?: string;
  tid: string;
  text: string;
  segmented?: boolean;
  leakage_text?: string;
  leakage?: Leakage[];
  note_id?: string;
  date?: string | null;
  signature?: string;
}

export interface Leakage {
  id: string;
  text: string;
  spans?: string[];
  polarity: "accept" | "reject";
  weight: number;
}

export interface DecisionNote {
  note_id?: string;
  date?: string | null;
  signature?: string;
  decision?: string;
  text?: string;
}

export type RawEdge = [string, string, RelationLabel, EdgeKind];

export interface Paper {
  year?: string;
  paper_id: string;
  title?: string;
  decision: Decision;
  conference?: string;
  metareview: MetaReview | null;
  threads: Thread[];
  edges: RawEdge[];
  scores?: Record<string, number[]>;
  score_labels?: Record<string, string>;
  aspects?: Record<string, string>;
  review_criteria?: RawEdge[];
  abstract?: string;
  tldr?: string;
  keywords?: string[];
  venue?: string;
  primary_area?: string;
  date?: string | null;
  number?: number | null;
  decision_note?: DecisionNote | null;
  official_scores?: OfficialScores | null;
  corrupted?: boolean;
}

export interface OfficialScores {
  scales?: Record<string, [number, number]>;
  n_reviews?: number;
  reviewers?: Record<string, number | string | null>[];
  mean_norm?: Record<string, number | null>;
  aspects_mean_norm?: number | null;
}

export interface ViewerData {
  format?: string;
  version?: number;
  score_cols?: string[];
  papers: Paper[];
}

export type NodeKind = "rev" | "auth" | "meta" | "asp" | "stance" | "dec";

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  thread: number | string;
  turn: number;
  who: string;
  text: string;
  ac?: string;
  tid?: string;
  speaker?: Speaker;
  crit?: string;
  leak?: { polarity: "accept" | "reject"; weight: number };
}

export interface GraphEdge {
  id: string;
  s: string;
  t: string;
  l: RelationLabel;
  k: EdgeKind;
  intra: boolean;
}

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

export type FocusMode = "fade" | "near" | "chain" | "paths";

export type ColorBy = "role" | "polarity";

export type NodeClass = string;

export interface GraphFilters {
  sup: boolean;
  att: boolean;
  iso: boolean;
  thread: string;
  focus: FocusMode;
}
