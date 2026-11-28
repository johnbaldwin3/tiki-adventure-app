import { describe, expect, it } from "vitest";
import { familySummary, groupMembers, type MemberRow } from "./members";

const row = (id: string, initials: string, household: string, relation: MemberRow["relation"], extra: Partial<MemberRow> = {}): MemberRow => ({
  id,
  initials,
  display_name: initials,
  household_id: household,
  household_name: household,
  is_admin: false,
  joined_at: "2026-11-24T00:00:00Z",
  relation,
  ...extra,
});

describe("groupMembers", () => {
  const rows = [
    row("zz", "ZZ", "Aardvarks", "member"),
    row("gm", "GM", "John & Genny", "household", { is_admin: true }),
    row("sa", "SA", "Sam & Pat", "friend"),
    row("jb", "JB", "John & Genny", "me", { is_admin: true }),
    row("pa", "PA", "Sam & Pat", "friend"),
    row("le", "LE", "Lee", "member"),
  ];

  it("puts my bar first, then friends', then everyone else's by name", () => {
    const households = groupMembers(rows);
    expect(households.map((h) => [h.name, h.relation])).toEqual([
      ["John & Genny", "mine"],
      ["Sam & Pat", "friend"],
      ["Aardvarks", "member"],
      ["Lee", "member"],
    ]);
  });

  it("orders members John first, then by initials, and keeps flags", () => {
    const [mine, friends] = groupMembers(rows);
    expect(mine.members.map((m) => m.initials)).toEqual(["JB", "GM"]);
    expect(mine.members[0]).toMatchObject({ relation: "me", isAdmin: true });
    expect(friends.members.map((m) => m.initials)).toEqual(["PA", "SA"]);
  });

  it("treats an unknown relation as a plain member", () => {
    const [h] = groupMembers([row("x", "XX", "X", "stranger" as MemberRow["relation"])]);
    expect(h.relation).toBe("member");
    expect(h.members[0].relation).toBe("member");
  });

  it("counts members and bars", () => {
    expect(familySummary(groupMembers(rows))).toBe("6 members in 4 bars");
    expect(familySummary(groupMembers([row("jb", "JB", "Solo", "me")]))).toBe("1 member in 1 bar");
    expect(familySummary([])).toBe("0 members in 0 bars");
  });
});
