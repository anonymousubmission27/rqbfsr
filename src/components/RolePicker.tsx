import { useState } from "react";
import { prettySignature } from "../lib/forum";
import { countAC, graphIndex, reviewThreads } from "../lib/model";
import { ROLES, type Role } from "../lib/roles";
import { hrefOf, type Year } from "../lib/route";
import type { Paper } from "../lib/types";
import Icon from "./Icon";
import Ring from "./Ring";
import RoleIcon from "./RoleIcon";
import SourceNote from "./SourceNote";
import TaggedText from "./TaggedText";

const none = () => null;
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** The choice of the perspective: one line each, next to the ring, which lights up what that perspective looks at. */
export default function RolePicker({ year, paper }: { year: Year; paper: Paper }) {
  const reviews = reviewThreads(paper);
  const [lit, setLit] = useState<{ role: Role; reviewer: number | null } | null>(null);
  const light = (role: Role, reviewer: number | null = null) => {
    const f = () => setLit({ role, reviewer });
    return { onMouseEnter: f, onFocus: f };
  };
  // the same counts as in the list of the papers
  const messages = paper.threads.reduce((k, t) => k + t.messages.length, 0);
  const args = reviews.reduce((k, t) => k + t.messages.reduce((n, m) => n + countAC(m.text), 0), countAC(paper.metareview?.text));
  const to = (role: Role, reviewer: number | null = null) => hrefOf({ year, paper: paper.paper_id, role, reviewer });
  return (
    <main className="screen">
      <div className="roles-page">
        <header>
          <p className="muted role-area">{[paper.primary_area, many(reviews.length, "reviewer"), many(messages, "message"), many(args, "argument")].filter(Boolean).join(" · ")}</p>
          <h1 className="page-title">{paper.title}</h1>
          {paper.tldr?.trim() && <div className="lead"><TaggedText text={paper.tldr} tid="" g={graphIndex(paper)} score={none} aspect={none} onOpen={none} /></div>}
        </header>
        <div className="roles-body">
          <figure className="roles-ring">
            <Ring paper={paper} role={lit?.role ?? null} reviewer={lit?.reviewer ?? null} labels />
            <figcaption>
              <span className="k rev">reviewers</span> <span className="k auth">authors</span> <span className="k meta">meta-review</span> <span className="k asp">criteria</span>
              <span className="lines">lines: <span className="sup">support</span>, <span className="att">attack</span></span>
            </figcaption>
          </figure>
          <section aria-labelledby="whose" onMouseLeave={() => setLit(null)}>
            <h2 id="whose">Whose eyes do you want to use?</h2>
            <ul className="roles">
              {ROLES.map(r => {
                const off = r.id === "meta" && !paper.metareview;
                return (
                  <li key={r.id} className={off ? "off" : undefined}>
                    <div className="role-row" {...(off ? {} : light(r.id))}>
                      <RoleIcon role={r} size={36} />
                      {off ? <span className="role-name">{r.name}</span> : <a className="role-name" href={to(r.id)}>{r.name}</a>}
                      <span className="role-short">{off ? "This paper has no meta-review." : r.id === "reviewer" && reviews.length > 1 ? "All the reviews, and what came back" : r.short[0].toUpperCase() + r.short.slice(1)}</span>
                      {!off && <Icon name="chevron" size={18} className="role-go" />}
                    </div>
                    {r.id === "reviewer" && reviews.length > 1 && (
                      <div className="role-which" role="group" aria-label="Or just one of them">
                        {reviews.map((t, k) => (
                          <a key={t.i} href={to("reviewer", t.i)} {...light("reviewer", t.i)} title={prettySignature(t.name)}>Reviewer {k + 1}</a>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
        <SourceNote id={paper.paper_id} />
      </div>
    </main>
  );
}
