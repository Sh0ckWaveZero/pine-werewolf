const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/** Equal-jitter exponential delay, capped at 30 seconds. */
export function reconnectDelay(
  attempt: number,
  random: () => number = Math.random,
): number {
  const exponent = Math.min(5, Math.max(0, Math.floor(attempt)));
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** exponent);
  const jitter = Math.min(1, Math.max(0, random()));
  return Math.round(ceiling / 2 + jitter * (ceiling / 2));
}
