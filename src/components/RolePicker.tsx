import { useState } from "react";
import { prettySignature, ratingScale } from "../lib/forum";
import { reviewThreads } from "../lib/model";
import { ROLES, type Role } from "../lib/roles";
import { hrefOf, type Year } from "../lib/route";
import type { Paper } from "../lib/types";
import Ring from "./Ring";
import TaggedText from "./TaggedText";
import { graphIndex } from "../lib/model";

const none = () => null;

export default function RolePicker({ year, paper }: { year: Year; paper: Paper }) {
  const reviews = reviewThreads(paper);
  const [lit, setLit] = useState<{ role: Role; reviewer: number | null } | null>(null);
  const on = (role: Role, reviewer: number | null = null) => {
    const f = () => setLit({ role, reviewer });
    return { onMouseEnter: f, onFocus: f };
  };
  return (
    <main className="screen">
      <div className="roles-page">
        <header>
          <p className="muted role-area">{paper.primary_area}</p>
          <h1 className="page-title">{paper.title}</h1>
          {paper.tldr?.trim() && <div className="lead"><TaggedText text={paper.tldr} tid="" g={graphIndex(paper)} score={none} aspect={none} onOpen={none} /></div>}
        </header>
        <div className="roles-body">
          <div className="roles-ring"><Ring paper={paper} role={lit?.role ?? null} reviewer={lit?.reviewer ?? null} labels /></div>
          <div onMouseLeave={() => setLit(null)}>
            <h2>Whose eyes do you want to use?</h2>
            <ul className="roles">
              {ROLES.map(r => {
                const off = r.id === "meta" && !paper.metareview;
                return (
                  <li key={r.id} {...on(r.id)} className={r.id === "reviewer" ? "has-which" : undefined}>
                    <span className={`role-key ${r.swatch}`} aria-hidden="true" />
                    <div>
                      {off ? <span className="role-name muted">{r.name}</span>
                        : <a className="role-name" href={hrefOf({ year, paper: paper.paper_id, role: r.id })}>{r.name}</a>}
                      <p>{off ? "This paper has no meta-review." : r.shows}</p>
                      {r.id === "reviewer" && (
                        <div className="role-which" role="group" aria-label="Which reviewer">
                          <a href={hrefOf({ year, paper: paper.paper_id, role: "reviewer" })}>All</a>
                          {reviews.map((t, k) => (
                            <a key={t.i} href={hrefOf({ year, paper: paper.paper_id, role: "reviewer", reviewer: t.i })}
                              onMouseOver={e => { e.stopPropagation(); setLit({ role: "reviewer", reviewer: t.i }); }}
                              onFocus={e => { e.stopPropagation(); setLit({ role: "reviewer", reviewer: t.i }); }}>
                              R{k + 1} · {prettySignature(t.name).replace(/^Reviewer /, "")}{t.rating[1] != null && <span className="n">{t.rating[1]}/{ratingScale(year).max}</span>}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </main>
  );
}
