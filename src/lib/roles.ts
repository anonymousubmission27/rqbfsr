export type Role = "meta" | "chair" | "reviewer" | "author" | "external";

export interface RoleInfo {
  id: Role;
  slug: string;
  name: string;
  short: string;
  swatch: string;
}

export const ROLES: RoleInfo[] = [
  { id: "external", slug: "external", name: "External viewer", swatch: "ext", short: "the whole discussion, replayed" },
  { id: "author", slug: "author", name: "Author", swatch: "auth", short: "every criticism, and the reply it got" },
  { id: "reviewer", slug: "reviewer", name: "Reviewer", swatch: "rev", short: "one review, and what came back" },
  { id: "meta", slug: "metareviewer", name: "Meta-reviewer", swatch: "meta", short: "the meta-review as a graph of its own" },
  { id: "chair", slug: "programchair", name: "Program chair", swatch: "chair", short: "the whole graph, then the decision" },
];
export const roleInfo = (r: Role): RoleInfo => ROLES.find(x => x.id === r)!;
