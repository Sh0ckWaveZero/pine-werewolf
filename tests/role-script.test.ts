import { expect, test } from "bun:test";
import { roleScript, tourRoles } from "../src/client/role-script";
import { ROLES, type Role, decks, details, roleCountsFor } from "../src/shared/roles";

test("every role has its own words under both rules, naming the role", () => {
  const all = Object.fromEntries(ROLES.map((r) => [r, 1])) as Record<Role, number>;
  for (const rules of ["original", "classic"] as const) {
    const scripts = ROLES.map((r) => roleScript(r, rules, all));
    expect(new Set(scripts).size).toBe(ROLES.length);
    ROLES.forEach((r, i) => expect(scripts[i]).toContain(details[r][1]));
  }
});

test("the introduction covers each role in the deck once and nothing else", () => {
  decks.forEach((_, deck) => {
    const counts = roleCountsFor(12, deck);
    const roles = tourRoles(counts);
    expect(new Set(roles).size).toBe(roles.length);
    expect(roles.reduce((n, r) => n + counts[r], 0)).toBe(12);
  });
});

/** The roles a text names. Longer names first: "wolf" is part of several others in Thai. */
function named(text: string) {
  const found: Role[] = [];
  for (const r of [...ROLES].sort((a, b) => details[b][1].length - details[a][1].length)) {
    if (text.includes(details[r][1])) found.push(r);
    text = text.replaceAll(details[r][1], "|");
  }
  return found;
}

test("a script never names a role that is not in the game", () => {
  for (const rules of ["original", "classic"] as const)
    decks.forEach((_, deck) => {
      const counts = roleCountsFor(12, deck);
      for (const role of tourRoles(counts))
        // The village and the wolves are in every game.
        expect(
          named(roleScript(role, rules, counts)).filter((r) => !counts[r] && r !== "villager" && r !== "wolf"),
        ).toEqual([]);
    });
});

test("the seer is warned about exactly the traps in the deck", () => {
  const plain = roleCountsFor(12, 0);
  expect(named(roleScript("seer", "original", plain)).filter((r) => r !== "villager")).toEqual(["seer", "wolf"]);
  const trapped = named(roleScript("seer", "original", { ...plain, lycan: 1, wolfman: 1, vampire: 1 })).filter((r) => r !== "villager");
  expect(trapped.sort()).toEqual(["lycan", "seer", "vampire", "wolf", "wolfman"]);
});
