import { describe, expect, it } from 'bun:test';
import { seatRing } from '../src/client/seats';
import { MAX_PLAYERS, MIN_PLAYERS } from '../src/shared/roles';

describe('seat ring', () => {
  it('gives every room one seat per player, all on the edge of its grid', () => {
    for (let seats = MIN_PLAYERS; seats <= MAX_PLAYERS; seats += 1) {
      const ring = seatRing(seats);
      const key = ([row, column]: readonly [number, number]) => `${row}:${column}`;
      expect(ring.cells).toHaveLength(seats);
      expect(new Set(ring.cells.map(key)).size).toBe(seats);
      expect(ring.rows).toBeLessThanOrEqual(4);
      expect(ring.columns).toBeLessThanOrEqual(4);
      for (const [row, column] of ring.cells) {
        expect(row).toBeGreaterThanOrEqual(1);
        expect(row).toBeLessThanOrEqual(ring.rows);
        expect(column).toBeGreaterThanOrEqual(1);
        expect(column).toBeLessThanOrEqual(ring.columns);
        // A seat in the middle would sit on the campfire.
        const onTheEdge =
          [1, ring.rows].includes(row) || [1, ring.columns].includes(column);
        expect(onTheEdge).toBe(true);
      }
    }
  });

  it('is the same ring seen in a mirror, except for eleven seats', () => {
    for (let seats = MIN_PLAYERS; seats <= MAX_PLAYERS; seats += 1) {
      const ring = seatRing(seats);
      const mirrored = new Set(
        ring.cells.map(
          ([row, column]) => `${row}:${ring.columns + 1 - column}` as const,
        ),
      );
      const symmetric = ring.cells.every(([row, column]) =>
        mirrored.has(`${row}:${column}`),
      );
      // Eleven has no mirrored subset of a twelve-cell ring, so one corner stays open.
      expect(symmetric).toBe(seats !== 11);
    }
  });

  it('keeps the prototype layout for eight and clamps sizes outside the range', () => {
    expect(seatRing(8)).toEqual({
      rows: 3,
      columns: 3,
      cells: [
        [1, 1],
        [1, 2],
        [1, 3],
        [2, 3],
        [3, 3],
        [3, 2],
        [3, 1],
        [2, 1],
      ],
    });
    expect(seatRing(1).cells).toHaveLength(MIN_PLAYERS);
    expect(seatRing(99).cells).toHaveLength(MAX_PLAYERS);
  });
});
