import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("stores the seat count of a room", () => {
    const store = new RoomPersistence(":memory:");
    try {
      store.save({ ...sample(), size: 11 });
      expect(store.loadAll()[0].size).toBe(11);
    } finally {
      store.close();
    }
  });

  it("skips rows it cannot read, keeps them on disk and reports them", () => {
    const dir = mkdtempSync(join(tmpdir(), "werewolf-rooms-"));
    const store = new RoomPersistence(join(dir, "rooms.sqlite"));
    const warnings: unknown[] = [];
    const warn = console.warn;
    console.warn = (line: unknown) => warnings.push(line);
    try {
      store.save(sample());
      const raw = new Database(store.path);
      try {
        const insert = raw.query(
          "INSERT INTO rooms (code, snapshot, updated_at) VALUES (?, ?, 0)",
        );
        insert.run("BAD001", "{not json");
        insert.run(
          "BAD002",
          JSON.stringify({ version: 2, code: "BAD002" }),
        );
      } finally {
        raw.close();
      }
      expect(store.loadAll().map((room) => room.code)).toEqual(["ABC123"]);
      expect(warnings.map((line) => JSON.parse(String(line)).event)).toEqual([
        "persistence.row_unreadable",
        "persistence.row_unsupported",
      ]);
      // Nothing was deleted: an operator or a newer build can still look at them.
      const check = new Database(store.path);
      try {
        expect(
          (check.query("SELECT count(*) AS n FROM rooms").get() as { n: number })
            .n,
        ).toBe(3);
      } finally {
        check.close();
      }
    } finally {
      console.warn = warn;
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
