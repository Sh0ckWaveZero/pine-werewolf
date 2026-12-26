import { expect, test } from "bun:test";
import { wakeScript } from "../src/client/night-script";
import { Game } from "../src/shared/game";
import { callOf, nightCalls } from "../src/shared/night";
import { decks, roleCountsFor, roleLabels } from "../src/shared/roles";

const basic = roleCountsFor(8, 0);

test("the calls follow the deck, the round and the rules", () => {
  expect(nightCalls(basic, "original", 1)).toEqual(["wolf", "seer", "doctor"]);
  const full = { ...basic, cupid: 1, mason: 2, minion: 1, hunter: 1, witch: 1 };
  expect(nightCalls(full, "original", 1)).toEqual(["cupid", "mason", "minion", "wolf", "seer", "doctor", "witch"]);
  expect(nightCalls(full, "original", 2)).toEqual(["wolf", "seer", "doctor", "witch"]);
  expect(nightCalls(full, "classic", 2)).toEqual(["wolf", "seer", "doctor", "hunter", "witch"]);
});

test("the whole pack answers one call, even without a plain wolf", () => {
  for (const r of ["wolf", "cub", "wolfman"]) expect(callOf(r)).toBe("wolf");
  expect(callOf("villager")).toBeUndefined();
  expect(nightCalls({ ...basic, wolf: 0, cub: 2 }, "original", 1)).toContain("wolf");
});

test("every call has words that close the last role's eyes and open the next", () => {
  decks.forEach((_, deck) => {
    const calls = nightCalls(roleCountsFor(12, deck), "original", 1);
    calls.forEach((role, i) => {
      const [close, open] = wakeScript(calls, i, 1).split("\n");
      expect(close).toBe(i ? `${roleLabels[calls[i - 1]]}หลับตา` : "กลางคืนมาถึงแล้ว ทุกคนปิดไมค์และหลับตา");
      expect(open).toStartWith(`${roleLabels[role]}ลืมตา `);
      expect(open).not.toContain("undefined");
    });
  });
});

test("a seer learns the answer on confirming, once a night, and it survives a restart", () => {
  const counts = { ...basic, villager: 3, mystic: 1 };
  const g = new Game(["a", "b", "c", "d", "e", "f", "g", "h"], { counts, rules: "original" });
  const id = (role: string) => Object.keys(g.roles).find((p) => g.roles[p] === role)!;
  const [seer, mystic, wolf, doctor] = ["seer", "mystic", "wolf", "doctor"].map(id);
  expect(g.look(seer)).toBe(false);
  g.choose(seer, wolf);
  expect(g.info(seer)).toBe("");
  expect(g.look(seer)).toBe(true);
  expect(g.info(seer)).toBe(`${wolf}: เป็นหมาป่าหรือแวมไพร์`);
  g.choose(mystic, doctor);
  g.look(mystic);
  expect(g.info(mystic)).toBe(`${doctor}: บอดี้การ์ด`);
  g.choose(doctor, seer);
  expect(g.look(doctor)).toBe(false);
  const back = Game.restore(structuredClone(g.snapshot()));
  expect(back.targets(seer)).toEqual([]);
  expect(() => back.choose(seer, doctor)).toThrow();
  back.next();
  expect(back.info(seer)).toBe(`${wolf}: เป็นหมาป่าหรือแวมไพร์`);
  expect(back.powers.looked).toBeUndefined();
});
