import { isWolf, type Counts, type Role, type Rules } from "./roles";

/** The order the GM wakes the roles in. The pack wakes together, under "wolf". */
const order: Role[] = [
  "cupid", "doppel", "mason", "minion", "wolf", "vampire", "seer", "mystic",
  "apprentice", "doctor", "spellcaster", "hag", "cult", "hunter", "witch",
];
/** These wake once, on the first night, to make a choice or to meet each other. */
const firstNightOnly: Role[] = ["cupid", "doppel", "mason", "minion"];

/** The call a role answers to. */
export const callOf = (role?: string): Role | undefined =>
  isWolf(role) ? "wolf" : order.find((r) => r === role);

/**
 * Tonight's calls, from the deck and never from who is alive: a dead role is still called,
 * so the table cannot tell. The original hunter shoots when dying, so nobody wakes them.
 */
export const nightCalls = (counts: Counts, rules: Rules, round: number): Role[] =>
  order.filter(
    (r) =>
      (r === "wolf" ? counts.wolf + counts.cub + counts.wolfman : counts[r]) > 0 &&
      (round === 1 || !firstNightOnly.includes(r)) &&
      !(rules === "original" && r === "hunter"),
  );
