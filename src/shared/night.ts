import { ROLES, extraRoles, isWolf, type Counts, type Role, type Rules } from "./roles";

/** The order the GM wakes the roles in. The pack wakes together, under "wolf". */
const order: Role[] = [
  "cupid", "doppel", "mason", "minion", "wolf", "vampire", "seer", "mystic",
  "apprentice", "doctor", "spellcaster", "hag", "cult", "hunter", "witch",
];
/** These wake once, on the first night, to make a choice or to meet each other. */
const firstNightOnly = new Set<Role>(["cupid", "doppel", "mason", "minion"]);
const introOrder = [...new Set([...order, ...ROLES])];

/** Everyone who hunts with the pack. */
export const packSize = (counts: Counts) => counts.wolf + counts.cub + counts.wolfman;

/**
 * The order the GM introduces the roles in after the deal: those with a night call first, then the rest.
 * A pack meets under "wolf", also when the deck has no plain wolf.
 */
export const introRoles = (counts: Counts): Role[] =>
  introOrder.filter(
    (r) => counts[r] > 0 || (r === "wolf" && packSize(counts) > 1),
  );

/** Whether a role opens its eyes for this introduction. The pack meets under "wolf". */
export const opensEyes = (role: string | undefined, called: Role) =>
  role === called || (called === "wolf" && isWolf(role));

/** The call a role answers to. */
export const callOf = (role?: string): Role | undefined =>
  isWolf(role) ? "wolf" : order.find((r) => r === role);

/**
 * Tonight's calls, from the deck and never from who is alive: a dead role is still called,
 * so the table cannot tell. The original hunter shoots when dying, so nobody wakes them.
 * With a drunk, every role the extra card can be is called too: someone may hold it, and the calls must not say which.
 */
export const nightCalls = (counts: Counts, rules: Rules, round: number): Role[] => {
  const extra = new Set(extraRoles(counts));
  return order.filter(
    (r) =>
      ((r === "wolf" ? packSize(counts) : counts[r]) > 0 || extra.has(r)) &&
      (round === 1 || !firstNightOnly.has(r)) &&
      !(rules === "original" && r === "hunter"),
  );
};
