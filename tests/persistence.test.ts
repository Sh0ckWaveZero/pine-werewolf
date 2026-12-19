import { describe, expect, it } from "bun:test";
import { Game } from "../src/shared/game";
import { RoomPersistence, type RoomSnapshot } from "../src/server/persistence";

function sample(): RoomSnapshot {
  const ids = Array.from({ length: 8 }, (_, index) => "player-" + index);
  const game = new Game(ids, { openingDay: true, quietFirstNight: true });
  game.next();
  game.choose(ids[0], ids[1]);
  return {
    version: 1,
    code: "ABC123",
    phase: "vote",
    gm: {
      id: "gm-id",
      name: "Game Master",
      token: "secret-gm-token",
      bot: false,
      ready: false,
      mute: false,
    },
    players: ids.map((id, index) => ({
      id,
      name: "player " + index,
      token: "secret-" + index,
      bot: index === 7,
      ready: index === 7,
      mute: false,
    })),
    game: game.snapshot(),
    introRemainingMs: 0,
    dealRemainingMs: 0,
    rev: 4,
    left: 55,
    remainingMs: 54_321,
    paused: false,
    opened: [ids[0]],
    accepted: [],
    locked: [ids[0]],
    chatSeq: 3,
    chat: [
      {
        id: 3,
        from: ids[0],
        name: "wolf",
        text: "secret vote note",
        secret: true,
        at: 1234,
      },
    ],
    emptySince: 0,
  };
}

describe("room persistence", () => {
  it("round-trips player tokens, secret chat, timers, votes, and game internals", () => {
    const store = new RoomPersistence(":memory:");
    try {
      const before = sample();
      store.save(before);
      const [after] = store.loadAll();
      if (!after.game || !before.game) throw Error("missing saved game");
      expect(after).toEqual(before);
      expect(Game.restore(after.game).snapshot()).toEqual(before.game);
    } finally {
      store.close();
    }
  });

  it("updates and deletes rooms without sharing state between databases", () => {
    const first = new RoomPersistence(":memory:");
    const second = new RoomPersistence(":memory:");
    try {
      const room = sample();
      first.save(room);
      expect(second.loadAll()).toEqual([]);
      first.save({ ...room, rev: room.rev + 1 });
      expect(first.loadAll()).toHaveLength(1);
      expect(first.loadAll()[0].rev).toBe(room.rev + 1);
      first.delete(room.code);
      expect(first.loadAll()).toEqual([]);
    } finally {
      first.close();
      second.close();
    }
  });
});
