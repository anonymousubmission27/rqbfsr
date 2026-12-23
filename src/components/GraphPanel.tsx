import type { Chain, ChainDir, ChainSet } from "../lib/chains";
import { EVAL_SEMANTICS } from "../lib/evaluation";
import { META, REL, REVIEWERS_MEAN, fmtScore, graphStats, rawScoreOf, scoreOf, stanceId, type AspectWeights } from "../lib/model";
import { POLARITY_NAME, polarityOf, type Polarity } from "../lib/polarity";
import { semLabel, type SemResult } from "../lib/semantics";
import type { GraphEdge, GraphIndex, NodeClass, Paper } from "../lib/types";
import type { ChainRef } from "./GraphView";
import Icon from "./Icon";

interface Props {
  paper: Paper;
  g: GraphIndex;
  /** the graph of the meta-review is shown */
  withMeta: boolean;
  /** graph shown with the arguments of the authors, or without them */
  withAuthors: boolean;
  /** final value of criteria, stances and Acceptance */
  top: Record<string, number> | null;
  /** threads (reviewers) left out of the graph */
  hiddenThreads: number[];
  /** polarities of the reviewer arguments left out of the graph */
  hidePol: Polarity[];
  sel: string | null;
  edgeSel: string | null;
  back: string | null;
  scoreCols: string[];
  /** initial weights of the criteria */
  aspW: AspectWeights;
  /** semantics applied to the graph: its updated weights are shown after the scores */
  sem: SemResult | null;
  onSelect: (nid: string) => void;
  onBack: () => void;
  onShowInText: (nid: string) => void;
  onHoverEdge: (eid: string, on: boolean) => void;
  /** "paths" mode: the chains through the selected node */
  chains: Record<ChainDir, ChainSet> | null;
  pinned: ChainRef | null;
  onHoverChain: (r: ChainRef | null) => void;
  onPinChain: (r: ChainRef) => void;
  onStepChain: (d: 1 | -1) => void;
  /** class of nodes highlighted in the graph (shared with the legend) */
  hiClass: NodeClass | null;
  onToggleClass: (k: NodeClass) => void;
}

const KEYS: [string, string][] = [
  ["/", "find an argument (Enter: next result)"], ["Esc", "deselect"], ["⌫", "previous node"], ["F", "fit to view"], ["+ / −", "zoom"], ["P", "show or hide this panel"],
];

const snip = (s: string, k: number) => (s.length > k ? `${s.slice(0, k)}…` : s);

/** Side panel of the graph: overview, or the details of the selected node or edge. */
export default function GraphPanel({
  paper, g, withMeta, withAuthors, top, hiddenThreads, hidePol, sel, edgeSel, back, scoreCols, aspW, sem, onSelect, onBack, onShowInText, onHoverEdge,
  chains, pinned, onHoverChain, onPinChain, onStepChain, hiClass, onToggleClass,
}: Props) {
  if (edgeSel && g.byId[edgeSel]) {
    const e = g.byId[edgeSel], s = g.node[e.s], t = g.node[e.t];
    return (
      <div className="gpanel-body">
        <div className="ghead"><b>Relation</b>{e.intra && <span className="pill">same message</span>}</div>
        <NodeCard id={s.id} label={s.label} who={s.who} text={s.text} onSelect={onSelect} />
        <div className={`edge-arrow ${e.l}`}><span className={`rl ${e.l}`}>{REL[e.l][0]}</span> ↓</div>
        <NodeCard id={t.id} label={t.label} who={t.who} text={t.text} onSelect={onSelect} />
      </div>
    );
  }

  if (!sel || !g.node[sel]) {
    const st = graphStats(g);
    const v2 = (id: string) => (top?.[id] != null ? top[id].toFixed(2) : "–");
    const out = [
      ...hidePol.map(k => (k === "str" ? "strengths" : "weaknesses")),
      hiddenThreads.length > 0 && `${hiddenThreads.length} reviewer${hiddenThreads.length === 1 ? "" : "s"}`,
      !withAuthors && "the authors' replies",
      !withMeta && paper.metareview && "the meta-review",
    ].filter(Boolean);
    return (
      <div className="gpanel-body">
        <div className="ghead"><b>How to read this graph</b></div>
        <p className="muted small">
          {withMeta ? <>Two separate graphs: the <b>reviewers</b>, one thread each, and the <b>meta-review</b>. No relation links them, or one reviewer to another.</>
            : <>The graph of the <b>reviewers</b>, one thread each. No relation links one reviewer to another.</>}
          {" "}Every small node is an argument; an arrow goes to what it supports or attacks, up to the three criteria of its own thread.
        </p>
        <p className="muted small">
          Each stance is 0.4 soundness + 0.2 presentation + 0.4 contribution. {withMeta
            ? "Acceptance is half the mean stance of the reviewers and half the stance of the meta-review." : "Acceptance is the mean stance of the reviewers."} From 0.5 up, the predicted outcome is Accept.
        </p>
        <dl className="kv">
          {g.node[REVIEWERS_MEAN] && <><dt>Mean of the reviewers</dt><dd>{v2(REVIEWERS_MEAN)}</dd></>}
          {withMeta && <><dt>Stance of the meta-review</dt><dd>{v2(stanceId(META))}</dd></>}
          <dt><b>Acceptance</b></dt><dd>{v2("Acceptance")}</dd>
        </dl>
        {out.length > 0 && <p className="muted small"><b>Left out now:</b> {out.join(", ")}. The values are computed on the rest.</p>}
        <dl className="kv">
          <dt>Arguments</dt><dd>{st.args}</dd>
          <dt>Supports</dt><dd className="sup">{st.support}</dd>
          <dt>Attacks</dt><dd className="att">{st.attack}</dd>
          <dt>Reviewers and authors</dt><dd>{st.inThreads}</dd>
          <dt>Reviewers → criteria</dt><dd>{st.reviewCriteria}</dd>
          {withMeta && <><dt>Meta-review → criteria</dt><dd>{st.metaCriteria}</dd></>}
          <dt>Isolated arguments</dt><dd>{st.isolated}</dd>
        </dl>
        <h4>Keyboard</h4>
        <dl className="keys">
          {KEYS.map(([k, d]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>)}
        </dl>
      </div>
    );
  }

  const n = g.node[sel];
  if (n.kind === "stance" || n.kind === "dec") {
    const parts = g.means.filter(m => m.t === n.id);
    return (
      <div className="gpanel-body">
        <div className="ghead"><b>{n.label}</b><span className="muted">{n.who}</span></div>
        <p className="muted small">A weighted mean, not an argument.</p>
        <dl className="kv">
          {parts.map(m => (
            <div key={m.s} className="kv-row"><dt><button className="nlink" onClick={() => onSelect(m.s)}>{g.node[m.s].label}</button> × {+m.w.toFixed(2)}</dt>
              <dd>{top?.[m.s] != null ? top[m.s].toFixed(2) : "–"}</dd></div>
          ))}
          <div className="kv-row"><dt><b>{n.label}</b></dt><dd><b>{top?.[n.id] != null ? top[n.id].toFixed(2) : "–"}</b></dd></div>
        </dl>
        {back && <div className="btns"><button className="btn" onClick={onBack} title="Back to the previous node  ( ⌫ )"><Icon name="back" size={14} />{g.node[back]?.label ?? back}</button></div>}
      </div>
    );
  }
  const out = g.out[sel] ?? [], inc = g.inc[sel] ?? [];
  const fixed = n.kind === "asp";
  return (
    <div className="gpanel-body">
      <div className="ghead">
        <code className="node-label">{n.label}</code>
        <span className={`role-dot ${n.kind}`} aria-hidden="true" />
        <span className="muted">{n.who}</span>
        {n.kind === "rev" && polarityOf(paper, n.id) && (
          <button className="class-btn inline" aria-pressed={hiClass === `pol-${polarityOf(paper, n.id)}`}
            title="Highlight every argument of this kind" onClick={() => onToggleClass(`pol-${polarityOf(paper, n.id)}`)}>
            <span className={`pol-chip pol-${polarityOf(paper, n.id)}`}>{POLARITY_NAME[polarityOf(paper, n.id)!]}</span>
          </button>
        )}
      </div>
      {n.text && <div className="gtext">{n.text}</div>}
      {(scoreCols.length > 0 || sem?.strength) && (
        <dl className="kv">
          {scoreCols.map(c => (
            <div key={c} className="kv-row"><dt>{fixed ? "starts at" : "strength"}</dt>
              <dd>{fmtScore(n.kind === "meta" ? rawScoreOf(paper, n.id, c, scoreCols) : scoreOf(paper, n.id, c, scoreCols, "fixed", aspW))}</dd></div>
          ))}
          {fixed && !sem && top?.[n.id] != null && <div className="kv-row"><dt>ends at · {EVAL_SEMANTICS}</dt><dd>{fmtScore(top[n.id])}</dd></div>}
          {sem?.strength && (
            <div className="kv-row"><dt>updated strength · {semLabel(sem.settings.grad)}</dt>
              <dd>{fmtScore(sem.strength[n.id] ?? null)}</dd></div>
          )}
        </dl>
      )}
      <div className="btns">
        {back && <button className="btn" onClick={onBack} title="Back to the previous node  ( ⌫ )"><Icon name="back" size={14} />{g.node[back]?.label ?? back}</button>}
        {!fixed && <button className="btn" onClick={() => onShowInText(n.id)}>Show in the discussion</button>}
      </div>
      {chains && (
        <ChainSection g={g} chains={chains} pinned={pinned} onHover={onHoverChain} onPin={onPinChain} onStep={onStepChain} />
      )}
      <h4>Outgoing ({out.length})</h4>
      <RelList list={out} dir={0} g={g} onSelect={onSelect} onHoverEdge={onHoverEdge} />
      <h4>Incoming ({inc.length})</h4>
      <RelList list={inc} dir={1} g={g} onSelect={onSelect} onHoverEdge={onHoverEdge} />
    </div>
  );
}

function NodeCard({ id, label, who, text, onSelect }: { id: string; label: string; who: string; text: string; onSelect: (nid: string) => void }) {
  return (
    <div className="node-card">
      <div className="ghead"><button className="nlink" onClick={() => onSelect(id)}>{label}</button><span className="muted">{who}</span></div>
      {text && <div className="gtext">{text}</div>}
    </div>
  );
}

function RelList({ list, dir, g, onSelect, onHoverEdge }: {
  list: GraphEdge[]; dir: 0 | 1; g: GraphIndex; onSelect: (nid: string) => void; onHoverEdge: (eid: string, on: boolean) => void;
}) {
  if (!list.length) return <div className="none">None</div>;
  return (
    <ul className="rel-list">
      {list.map(e => {
        const other = g.node[dir === 0 ? e.t : e.s];
        return (
          <li key={e.id} onMouseEnter={() => onHoverEdge(e.id, true)} onMouseLeave={() => onHoverEdge(e.id, false)}>
            <div className="rel-head">
              <span className={`rl ${e.l}`}>{REL[e.l][dir]}</span>
              <button className="nlink" onClick={() => onSelect(other.id)}>{other.label}</button>
              {e.intra && <span className="muted"> · same message</span>}
            </div>
            <div className="muted small">{other.who}</div>
            {other.text && <div className="snip">{snip(other.text, 180)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

const EFFECT = { s: "support", a: "attack" } as const;

function ChainSection({ g, chains, pinned, onHover, onPin, onStep }: {
  g: GraphIndex; chains: Record<ChainDir, ChainSet>; pinned: ChainRef | null;
  onHover: (r: ChainRef | null) => void; onPin: (r: ChainRef) => void; onStep: (d: 1 | -1) => void;
}) {
  const total = chains.out.chains.length + chains.in.chains.length;
  const groups: [ChainDir, string, string][] = [
    ["out", "Leading up", "effect of this node on the last node of the chain"],
    ["in", "Arriving here", "effect of the first node of the chain on this node"],
  ];
  return (
    <section className="chains">
      <div className="chains-head">
        <h4>Chains ({total})</h4>
        {total > 0 && (
          <span className="chain-nav">
            <button className="btn" onClick={() => onStep(-1)} title="Previous chain  ( ← )" aria-label="Previous chain"><Icon name="back" size={14} /></button>
            <button className="btn" onClick={() => onStep(1)} title="Next chain  ( → )" aria-label="Next chain"><Icon name="back" size={14} className="flip" /></button>
          </span>
        )}
      </div>
      <p className="muted small">Hover a chain to highlight it, click to pin it. Attacking an attacker counts as support.</p>
      {groups.map(([dir, title, hint]) => {
        const set = chains[dir];
        const eff = { s: set.chains.filter(c => c.effect === "s").length, a: set.chains.filter(c => c.effect === "a").length };
        return (
          <div key={dir} className="chain-group">
            <div className="chain-group-head" title={hint}>
              <b>{title}</b> <span className="muted">{set.chains.length}{set.truncated ? "+" : ""}</span>
              {set.chains.length > 0 && <span className="muted"> · <span className="sup">{eff.s} support</span> · <span className="att">{eff.a} attack</span></span>}
            </div>
            {set.truncated && <p className="muted small">List cut short: too many chains, or very long ones.</p>}
            {!set.chains.length && <div className="none">None</div>}
            <ol className="chain-list" onMouseLeave={() => onHover(null)}>
              {set.chains.map((c, i) => (
                <ChainItem key={i} g={g} c={c} active={!!pinned && pinned.dir === dir && pinned.i === i}
                  onEnter={() => onHover({ dir, i })} onClick={() => onPin({ dir, i })} />
              ))}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

function ChainItem({ g, c, active, onEnter, onClick }: { g: GraphIndex; c: Chain; active: boolean; onEnter: () => void; onClick: () => void }) {
  return (
    <li className={`chain-item${active ? " active" : ""}`} onMouseEnter={onEnter}>
      <button className="chain-btn" onClick={onClick} aria-pressed={active}>
        <span className="chain-path">
          {c.nodes.map((id, k) => (
            <span key={k} className="chain-step">
              {k > 0 && <span className={`chain-arrow ${c.edges[k - 1].l}`}>{c.edges[k - 1].l === "s" ? "+" : "−"}→</span>}
              <code className={`chain-node ${g.node[id].kind}`}>{g.node[id].label}</code>
            </span>
          ))}
        </span>
        <span className={`chain-effect ${c.effect}`}>{EFFECT[c.effect]}</span>
      </button>
    </li>
  );
}
