/** The same rules as Coup: 25 XP for a finished game, another 25 for winning, a level every 100. */
export const XP_PER_LEVEL = 100;
export const matchXP = (won: boolean) => (won ? 50 : 25);
export const levelFor = (xp: number) => 1 + Math.floor(xp / XP_PER_LEVEL);

/** What `discord/me` answers. `login` is false on a server without a Discord app. */
export type Account = {
  login: boolean;
  /** The GM has microphone buttons on this server. */
  microphones?: boolean;
  me?: { name: string; image?: string; xp: number; games: number; wins: number };
};
