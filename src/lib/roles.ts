export type Role = "meta" | "chair" | "reviewer" | "author" | "external";

export interface RoleInfo {
  id: Role;
  /** in the address: no "-", which separates the thread of a reviewer */
  slug: string;
  name: string;
  /** what this perspective puts first */
  shows: string;
  /** the same in a few words, for the first page */
  short: string;
  /** colour of the role, as in the graph */
  swatch: string;
}

/** From the outside in, up to who decides. */
export const ROLES: RoleInfo[] = [
  { id: "external", slug: "external", name: "External viewer", swatch: "ext", short: "the whole discussion, replayed",
    shows: "The discussion replayed turn by turn, all the reviewers in parallel, while the graphs grow and each criterion rises or falls. Then the paper in one page." },
  { id: "author", slug: "author", name: "Author", swatch: "auth", short: "every criticism, and the reply it got",
    shows: "The reviews of your paper, your replies and how the reviewers answer you, with what each turn does to the graphs. Then why it ended as it did: what weighed most, and what your replies changed." },
  { id: "reviewer", slug: "reviewer", name: "Reviewer", swatch: "rev", short: "one review, and what came back",
    shows: "Your points and what came back: the authors reply to you, turn by turn, while your graph changes. Be one reviewer, or all of them." },
  { id: "meta", slug: "metareviewer", name: "Meta-reviewer", swatch: "meta", short: "the meta-review as a graph of its own",
    shows: "What the area chair writes, as a graph of its own: the arguments of the meta-review, the criteria they support or attack, and the stance they lead to." },
  { id: "chair", slug: "programchair", name: "Program chair", swatch: "chair", short: "the whole graph, then the decision",
    shows: "The whole picture: the graphs of the reviewers and of the meta-review, turn by turn if you go back. Then your decision, covered until you ask." },
];
export const roleInfo = (r: Role): RoleInfo => ROLES.find(x => x.id === r)!;
