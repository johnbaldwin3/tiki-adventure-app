/**
 * The family: every member of the app (member_directory(), migration
 * 0021), grouped into their households (shared bars). Names only: ratings
 * stay private to your household and friends (migration 0018).
 */

import { byTasterOrder } from "./people";

/** How a member relates to the viewer. */
export type Relation = "me" | "household" | "friend" | "member";

/** One row of member_directory(). */
export interface MemberRow {
  id: string;
  initials: string;
  display_name: string;
  household_id: string;
  household_name: string;
  is_admin: boolean;
  joined_at: string;
  relation: Relation;
}

export interface Member {
  id: string;
  initials: string;
  displayName: string;
  isAdmin: boolean;
  joinedAt: string;
  relation: Relation;
}

export interface Household {
  id: string;
  name: string;
  /** Mine (I'm in it), a friend's (I see their ratings), or anyone else's. */
  relation: "mine" | "friend" | "member";
  members: Member[];
}

const RELATIONS: Relation[] = ["me", "household", "friend", "member"];
const HOUSEHOLD_ORDER: Household["relation"][] = ["mine", "friend", "member"];

/**
 * Groups member rows into households: mine first, then friends', then
 * everyone else's, each by name. Inside a household, the usual taster
 * order (John before Genny, then by initials).
 */
export function groupMembers(rows: MemberRow[]): Household[] {
  const byId = new Map<string, Household>();
  for (const r of rows) {
    const relation: Relation = RELATIONS.includes(r.relation) ? r.relation : "member";
    let h = byId.get(r.household_id);
    if (!h) {
      h = { id: r.household_id, name: r.household_name, relation: "member", members: [] };
      byId.set(r.household_id, h);
    }
    h.members.push({
      id: r.id,
      initials: r.initials,
      displayName: r.display_name,
      isAdmin: r.is_admin === true,
      joinedAt: r.joined_at,
      relation,
    });
    if (relation === "me" || relation === "household") h.relation = "mine";
    else if (relation === "friend" && h.relation === "member") h.relation = "friend";
  }
  const households = [...byId.values()];
  for (const h of households) h.members.sort(byTasterOrder);
  return households.sort(
    (a, b) =>
      HOUSEHOLD_ORDER.indexOf(a.relation) - HOUSEHOLD_ORDER.indexOf(b.relation) ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  );
}

/** "5 members in 3 bars" style counts. */
export function familySummary(households: Household[]): string {
  const people = households.reduce((n, h) => n + h.members.length, 0);
  const bars = households.length;
  return `${people} ${people === 1 ? "member" : "members"} in ${bars} ${bars === 1 ? "bar" : "bars"}`;
}
