import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FlashRequest } from "../App";
import {
  countNodes, dateValue, fmtDate, formOf, prettySignature, replyTree, roleOfMessage, scoreNumber, type NoteNode, type Role, type ScoreInfo,
} from "../lib/forum";
import { splitFields } from "../lib/markdown";
import { aspectOf, countAC, fmt, leakagesOf, metaTaggedText, scoreOf, type MetaScore } from "../lib/model";
import { oneOf, usePref } from "../lib/prefs";
import type { GraphIndex, Message, Paper, Thread } from "../lib/types";
import Menu from "./Menu";
import TaggedText from "./TaggedText";

interface Props {
  paper: Paper;
  g: GraphIndex;
  scoreCol: string;
  scoreCols: string[];
  metaScore: MetaScore;
  onOpenNode?: (nid: string) => void;
  flash: FlashRequest | null;
  onFlashDone: () => void;
  /** thread shown at first: its number, or "all" */
  initialFilter?: string;
}

type Sort = "old" | "new";

/** Options of the text shared by every note. */
interface TextOpts {
  g: GraphIndex;
  markdown: boolean;
  score: (nid: string) => number | null;
  aspect: (nid: string) => string | null;
  onOpen?: (nid: string) => void;
  /** "Submission25568" */
  submission: string;
  /** scores of the review form of the edition */
  form: ScoreInfo[];
}

/** "flag_for_ethics_review" -> "Flag For Ethics Review" (the title used in the text of the fields). */
const fieldTitle = (key: string) => key.replace(/_/g, " ").replace(/\b\w/g, ch => ch.toUpperCase());

/**
 * The discussion as an OpenReview forum: the decision and the meta-review, then every official review with the
 * fields of its form in order (Summary, Soundness, ..., Code Of Conduct) and the replies nested below it.
 */
export default function TextView({ paper, g, scoreCol, scoreCols, metaScore, onOpenNode, flash, onFlashDone, initialFilter = "all" }: Props) {
  const [hl, setHl] = usePref("hl", true);
  const [ids, setIds] = usePref("ids", false);
  const [dim, setDim] = usePref("dim", false);
  const [markdown, setMarkdown] = usePref("markdown", true);
  const [showScores, setShowScores] = usePref("text-scores", false);
  const [showAspects, setShowAspects] = usePref("aspects", true);
  const [sort, setSort] = usePref<Sort>("forum-sort", "new", oneOf("old", "new"));
  // authors' rebuttals and meta-review shown or hidden: in the forum both always start shown (independent of the graph)
  const [showAuthors, setShowAuthors] = useState(true);
  const [showMeta, setShowMeta] = useState(true);
  const keep = useCallback((m: Message) => showAuthors || m.speaker !== "author", [showAuthors]);
  const hasAspects = Object.keys(paper.aspects ?? {}).length > 0;
  const [filter, setFilter] = useState(initialFilter);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const score = useCallback((nid: string) => (showScores ? scoreOf(paper, nid, scoreCol, scoreCols, metaScore) : null),
    [paper, scoreCol, scoreCols, metaScore, showScores]);
  const aspect = useCallback((nid: string) => aspectOf(paper, nid), [paper]);
  const opts: TextOpts = { g, markdown, score, aspect, onOpen: onOpenNode, submission: "", form: formOf(paper) };

  // threads with at least one message shown (a thread of authors' comments disappears without the authors)
  const visible = useMemo(() => paper.threads.filter(t => t.messages.some(keep)), [paper, keep]);
  const reviews = visible.filter(t => t.review !== false);
  const others = visible.filter(t => t.review === false);
  // reply trees of the messages shown: the replies to a hidden message move up to its parent
  const trees = useMemo(() => new Map(paper.threads.map(t => [t.i, pruneTree(replyTree(t), keep)])), [paper, keep]);
  const allTids = useMemo(() => [
    ...(paper.metareview ? [paper.metareview.tid] : []),
    ...paper.threads.flatMap(t => t.messages.map(m => m.tid)),
  ], [paper]);

  const toggle = useCallback((tid: string) => setCollapsed(c => {
    const n = new Set(c);
    if (n.has(tid)) n.delete(tid); else n.add(tid);
    return n;
  }), []);

  // a "show in text" request: show its thread, expand everything, then scroll to the component and flash it
  useEffect(() => {
    if (!flash) return;
    const n = g.node[flash.nid];
    if (n) {
      // a component of a role that is hidden: show that role again
      if (n.kind === "auth" && !showAuthors) setShowAuthors(true);
      if (n.kind === "meta" && !showMeta) setShowMeta(true);
      if (typeof n.thread === "number" && filter !== "all" && filter !== String(n.thread)) setFilter(String(n.thread));
      if (n.thread === "META") setFilter("all");
      setCollapsed(new Set());
      setPending(flash.nid);
    }
    onFlashDone();
  }, [flash, g, onFlashDone, filter, showAuthors, showMeta, setShowAuthors, setShowMeta]);
  useEffect(() => {
    if (!pending) return;
    const els = root.current?.querySelectorAll<HTMLElement>(`[data-nid="${CSS.escape(pending)}"]`);
    if (els?.length) {
      els[0].scrollIntoView({ block: "center" });
      els.forEach(el => {
        el.classList.remove("flash");
        void el.offsetWidth; // restart the animation
        el.classList.add("flash");
      });
    }
    setPending(null);
  }, [pending, filter, collapsed]);

  // a thread selected that is no longer shown (authors' comments hidden): back to all the threads
  useEffect(() => {
    if (filter !== "all" && !visible.some(t => String(t.i) === filter)) setFilter("all");
  }, [filter, visible]);

  // ← → switch reviewer when one is selected
  useEffect(() => {
    if (filter === "all") return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const ts = visible, i = ts.findIndex(x => String(x.i) === filter);
      const j = e.key === "ArrowRight" ? Math.min(i + 1, ts.length - 1) : Math.max(i - 1, 0);
      if (j !== i) setFilter(String(ts[j].i));
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [filter, visible]);

  const shownThreads = (filter === "all" ? visible : visible.filter(t => String(t.i) === filter))
    .slice()
    .sort((a, b) => (dateValue(a.messages[0]?.date) - dateValue(b.messages[0]?.date) || a.i - b.i) * (sort === "new" ? -1 : 1));
  const total = allTids.length + (paper.decision_note ? 1 : 0);
  const shownTop = filter === "all" ? (showAuthors && showMeta && paper.decision_note ? 1 : 0) + (showMeta && paper.metareview ? 1 : 0) : 0;
  const shown = shownTop + shownThreads.reduce((k, t) => k + t.messages.filter(keep).length, 0);
  const allCollapsed = collapsed.size >= allTids.length;
  const top: ReactNode[] = [];
  // the decision of the program chairs only with everyone; the meta-review unless "reviewers only"
  if (filter === "all" && showAuthors && showMeta && paper.decision_note) {
    top.push(
      <article key="decision" className="note top decision">
        <NoteHead title="Paper Decision" invitation="Decision" kind="decision"
          signature={paper.decision_note.signature || "Program_Chairs"} date={paper.decision_note.date} />
        <div className="note-content">
          <div className="note-field inline"><strong className="field-name">Decision:</strong>
            <span className={`decision-value ${paper.decision}`}>{paper.decision_note.decision ?? paper.decision}</span></div>
          {paper.decision_note.text?.trim() && (
            <div className="note-field inline"><strong className="field-name">Comment:</strong><span>{paper.decision_note.text}</span></div>
          )}
        </div>
      </article>,
    );
  }
  if (filter === "all" && showMeta && paper.metareview) {
    const mr = paper.metareview;
    const sig = mr.signature ?? "Area_Chair";
    top.push(
      <article key="meta" className={`note top meta${collapsed.has(mr.tid) ? " is-collapsed" : ""}`}>
        <NoteHead title={`Meta Review${opts.submission ? ` of ${opts.submission}` : ""} by ${prettySignature(sig)}`} invitation="Meta Review"
          kind="meta" signature={sig} date={mr.date} components={countAC(mr.text)} tid={mr.tid} collapsed={collapsed.has(mr.tid)} onToggle={toggle} />
        {!collapsed.has(mr.tid) && (
          <div className="note-content">
            {splitFields(metaTaggedText(paper)).map((f, k) => <TextField key={k} label={f.label} text={f.text} tid={mr.tid} opts={opts} />)}
            {leakagesOf(paper).length > 0 && (
              <div className="note-field leak-list">
                <strong className="field-name">Leakage:</strong>
                {leakagesOf(paper).map(l => {
                  const pol = l.polarity === "reject" ? "reject" : "accept";
                  const n = g.node[l.id];
                  return (
                    <button key={l.id} className={`leak-chip leak-${pol}`} disabled={!n || !onOpenNode} onClick={() => onOpenNode?.(l.id)}
                      title={`${l.text}\n${!n ? "not in the graph" : onOpenNode ? "(click: open in the graph)" : ""}`}>
                      <span className="leak-id">{l.id.slice(l.id.lastIndexOf("__") + 2)}</span>
                      {pol === "accept" ? "accept" : "reject"}{l.weight !== 1 && <span className="n">{l.weight}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </article>,
    );
  }

  return (
    <div className={`forum${hl ? " hl" : ""}${ids ? " show-ids" : ""}${dim ? " only-args" : ""}${showAspects ? " show-aspects" : ""}`} ref={root}>
      <div className="forum-section-title">
        <h3>Discussion</h3>
        <span className="muted">{shown} / {total} notes shown</span>
      </div>
      <div className="forum-bar">
        <div className="forum-filters" role="tablist" aria-label="Show">
          <button role="tab" className="ffilter" aria-selected={filter === "all"} onClick={() => setFilter("all")}>All</button>
          {reviews.map(t => (
            <button key={t.i} role="tab" className="ffilter" aria-selected={filter === String(t.i)} onClick={() => setFilter(String(t.i))}
              title={`Only the thread of ${prettySignature(t.name)}  ( ← → )`}>
              {prettySignature(t.name)}
              {t.rating?.[1] != null && <span className="n">{fmt(t.rating[1])}</span>}
            </button>
          ))}
          {others.map(t => (
            <button key={t.i} role="tab" className="ffilter" aria-selected={filter === String(t.i)} onClick={() => setFilter(String(t.i))}>
              {t.name}
            </button>
          ))}
        </div>
        <div className="forum-actions">
          <div className="chips" role="group" aria-label="Notes shown">
            <button className="chip" aria-pressed={showAuthors} onClick={() => setShowAuthors(v => !v)}
              title={showAuthors ? "Hide the authors' replies" : "Show the authors' replies"}>
              <span className="swatch auth" />Authors
            </button>
            {paper.metareview && (
              <button className="chip" aria-pressed={showMeta} onClick={() => setShowMeta(v => !v)}
                title={showMeta ? "Hide the meta-review" : "Show the meta-review"}>
                <span className="swatch meta" />Meta-review
              </button>
            )}
          </div>
          <label className="inline-label">Sort
            <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
              <option value="new">Newest first</option>
              <option value="old">Oldest first</option>
            </select>
          </label>
          <button className="btn" onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(allTids))}>
            {allCollapsed ? "Expand all" : "Collapse all"}
          </button>
          <Menu label="Display ▾" title="How the text is shown">
            <div className="menu-section">Text</div>
            <Check on={markdown} onChange={setMarkdown} label="Markdown and formulas" hint="As on OpenReview" />
            <Check on={dim} onChange={setDim} label="Dim the text that is not an argument" />
            <div className="menu-section">Arguments</div>
            <Check on={hl} onChange={setHl} label="Highlight" hint={onOpenNode && "Click an argument to open it in the graph"} />
            <Check on={ids} onChange={setIds} label="Argument IDs" />
            {scoreCol && <Check on={showScores} onChange={setShowScores} label="Strength" />}
            {hasAspects && <Check on={showAspects} onChange={setShowAspects} label="Aspects" />}
          </Menu>
        </div>
      </div>

      <div className="forum-replies">
        {top}
        {shownThreads.map(t => (t.review === false
          ? t.messages.filter(keep).map(m => (
            <div key={m.tid} className="note-tree top">
              <MessageNote t={t} m={m} opts={opts} collapsed={collapsed} onToggle={toggle} depth={0} />
            </div>
          ))
          : (trees.get(t.i) ?? []).map(root => (
            <TreeNote key={root.m.tid} node={root} t={t} opts={opts} collapsed={collapsed} onToggle={toggle} depth={0} />
          ))
        ))}
      </div>
    </div>
  );
}

/** The reply tree without the messages left out by keep: the replies to a removed message take its place. */
function pruneTree(n: NoteNode, keep: (m: Message) => boolean): NoteNode[] {
  const children = n.children.flatMap(c => pruneTree(c, keep));
  return keep(n.m) ? [{ m: n.m, children }] : children;
}

function TreeNote({ node, t, opts, collapsed, onToggle, depth }: {
  node: NoteNode; t: Thread; opts: TextOpts; collapsed: Set<string>; onToggle: (tid: string) => void; depth: number;
}) {
  const closed = collapsed.has(node.m.tid);
  return (
    <div className={`note-tree${depth === 0 ? " top" : ""}`}>
      <MessageNote t={t} m={node.m} opts={opts} collapsed={collapsed} onToggle={onToggle} replies={countNodes(node)} depth={depth} />
      {!closed && node.children.length > 0 && (
        <div className={`note-children${depth >= 4 ? " flat" : ""}`}>
          {node.children.map(c => (
            <TreeNote key={c.m.tid} node={c} t={t} opts={opts} collapsed={collapsed} onToggle={onToggle} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function MessageNote({ t, m, opts, collapsed, onToggle, replies = 0, depth }: {
  t: Thread; m: Message; opts: TextOpts; collapsed: Set<string>; onToggle: (tid: string) => void; replies?: number; depth: number;
}) {
  const role = roleOfMessage(m);
  const isReview = m.turn === 0 && t.review !== false;
  const sig = m.signature ?? (role === "author" ? "Authors" : t.name);
  const invitation = isReview ? "Official Review" : (m.note_type ?? "Official_Comment").replace(/_/g, " ");
  const of = opts.submission ? ` of ${opts.submission}` : "";
  const title = isReview ? `Official Review${of} by ${prettySignature(sig)}`
    : m.title?.trim() || `${invitation} by ${prettySignature(sig)}`;
  const closed = collapsed.has(m.tid);
  return (
    <article className={`note ${isReview ? "review" : "comment"} ${role}${depth % 2 ? " odd" : ""}${t.graph === false ? " outside" : ""}${closed ? " is-collapsed" : ""}`}>
      <NoteHead title={title} invitation={invitation} kind={isReview ? "review" : role === "author" ? "author" : "comment"} role={role}
        signature={sig} date={m.date} components={countAC(m.text)} tid={m.tid} collapsed={closed} onToggle={onToggle}
        replies={replies} outside={t.graph === false} />
      {!closed && (
        <div className="note-content">
          {isReview ? <ReviewFields m={m} opts={opts} /> : <TextField label={null} text={m.text} tid={m.tid} opts={opts} />}
        </div>
      )}
    </article>
  );
}

/** The fields of a review in the order of its form; text fields as Markdown, the others "Name: value". */
function ReviewFields({ m, opts }: { m: Message; opts: TextOpts }) {
  const parts = useMemo(() => splitFields(m.text), [m.text]);
  const byLabel = new Map(parts.filter(p => p.label).map(p => [p.label!, p]));
  const used = new Set<string>();
  const out: ReactNode[] = [];
  const order = m.field_order ?? [...parts.map(p => p.label ?? ""), ...Object.keys(m.extra_fields ?? m.review_scores ?? {})];
  for (const key of order) {
    const title = fieldTitle(key);
    const text = byLabel.get(title) ?? byLabel.get(key);
    if (text && !used.has(text.label!)) {
      used.add(text.label!);
      out.push(<TextField key={key} label={text.label} text={text.text} tid={m.tid} opts={opts} />);
      continue;
    }
    const v = m.extra_fields?.[key] ?? m.review_scores?.[key];
    if (v == null || v === "") continue;
    const info = opts.form.find(s => s.key === key);
    const num = info ? scoreNumber(v) : null;
    const name = num != null ? info?.names?.[num] : undefined;
    out.push(
      <div key={key} className={`note-field inline${info ? " score" : ""}`}>
        <strong className="field-name">{title}:</strong>
        <span className="field-value">{String(v)}{name && <span className="muted">: {name}</span>}</span>
      </div>,
    );
  }
  // fields of the text that are not in the form order (or text before the first field)
  parts.filter(p => !p.label || !used.has(p.label))
    .forEach((p, k) => out.push(<TextField key={`x${k}`} label={p.label} text={p.text} tid={m.tid} opts={opts} />));
  return <>{out}</>;
}

function TextField({ label, text, tid, opts }: { label: string | null; text: string; tid: string; opts: TextOpts }) {
  return (
    <div className="note-field">
      {label && <strong className="field-name">{label}:</strong>}
      <div className="field-value">
        <TaggedText text={text} tid={tid} g={opts.g} score={opts.score} aspect={opts.aspect} onOpen={opts.onOpen} markdown={opts.markdown} />
      </div>
    </div>
  );
}

function NoteHead({ title, invitation, kind, role, signature, date, components, tid, collapsed, onToggle, replies = 0, outside }: {
  title: string; invitation: string; kind: string; role?: Role; signature: string; date?: string | null; components?: number;
  tid?: string; collapsed?: boolean; onToggle?: (tid: string) => void; replies?: number; outside?: boolean;
}) {
  const when = fmtDate(date);
  return (
    <header className="note-head">
      {tid && onToggle && (
        <button className="note-toggle" onClick={() => onToggle(tid)} aria-expanded={!collapsed}
          title={collapsed ? "Expand" : "Collapse"} aria-label={collapsed ? "Expand the note" : "Collapse the note"}>
          {collapsed ? "+" : "−"}
        </button>
      )}
      <div className="note-heading">
        <h4 className="note-title">{title}</h4>
        <div className="note-meta">
          <span className={`invitation ${kind}`}>{invitation}</span>
          <span className={`signature ${role ?? ""}`}>{prettySignature(signature)}</span>
          {when && <span className="date">{when}</span>}
          {components != null && components > 0 && <span>{components} arguments</span>}
          {outside && <span>not in the graph</span>}
          {collapsed && replies > 0 && <span>{replies} {replies === 1 ? "hidden reply" : "hidden replies"}</span>}
        </div>
      </div>
    </header>
  );
}

function Check({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: ReactNode }) {
  return (
    <label className="menu-check">
      <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} />
      <span className="menu-item-text">
        <span>{label}</span>
        {hint && <span className="hint">{hint}</span>}
      </span>
    </label>
  );
}
