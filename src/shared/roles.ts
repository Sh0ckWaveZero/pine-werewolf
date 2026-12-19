export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 12;
/** Rooms open with this many seats; the GM can change it while waiting. */
export const DEFAULT_PLAYERS = 8;

export const ROLES = ['wolf', 'seer', 'doctor', 'villager'] as const;
export type Role = (typeof ROLES)[number];

/** The plan's table: two wolves up to eight players, three from nine. One seer and one doctor always. */
export function roleCountsFor(players: number): Record<Role, number> {
  const wolf = players >= 9 ? 3 : 2;
  return { wolf, seer: 1, doctor: 1, villager: players - wolf - 2 };
}
