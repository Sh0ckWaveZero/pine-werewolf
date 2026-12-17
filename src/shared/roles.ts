export const roleCounts = { wolf: 2, seer: 1, doctor: 1, villager: 4 } as const;
export type Role = keyof typeof roleCounts;
