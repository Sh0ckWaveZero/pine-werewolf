import { MAX_PLAYERS, MIN_PLAYERS } from "../shared/roles";

type Cell = readonly [row: number, column: number];

/** Seat cells clockwise from the top-left, each a ring that leaves the campfire in the middle. */
const RINGS: Record<number, readonly Cell[]> = {
  4: [[1, 1], [1, 3], [3, 3], [3, 1]],
  5: [[1, 1], [1, 2], [1, 3], [3, 3], [3, 1]],
  6: [[1, 1], [1, 2], [1, 3], [3, 3], [3, 2], [3, 1]],
  7: [[1, 1], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [2, 1]],
  8: [[1, 1], [1, 2], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [2, 1]],
  9: [[1, 1], [1, 3], [2, 3], [3, 3], [4, 3], [4, 2], [4, 1], [3, 1], [2, 1]],
  10: [[1, 1], [1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [3, 3], [3, 2], [3, 1], [2, 1]],
  11: [[1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [3, 1], [2, 1]],
  12: [[1, 1], [1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [3, 1], [2, 1]],
};

/** The seat ring for a room of `seats` players: the grid size and one cell per seat. */
export function seatRing(seats: number) {
  const cells = RINGS[Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, seats))];
  return {
    cells,
    rows: Math.max(...cells.map(([row]) => row)),
    columns: Math.max(...cells.map(([, column]) => column)),
  };
}
