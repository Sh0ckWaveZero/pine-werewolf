import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { roleGuides } from "../src/client/role-guide";
import { ROLES } from "../src/shared/roles";

test("every role has its own guide, line, voice cast and bundled audio clip", () => {
  expect(Object.keys(roleGuides).sort()).toEqual([...ROLES].sort());
  const guides = ROLES.map((r) => roleGuides[r]);
  expect(new Set(guides.map((g) => g.line)).size).toBe(ROLES.length);
  for (const role of ROLES) {
    const g = roleGuides[role];
    expect(g.tips.length).toBeGreaterThan(1);
    expect(["male", "female"]).toContain(g.voice);
    const clip = join(import.meta.dir, "..", "public", "assets", "voices", `${role}.mp3`);
    expect(existsSync(clip)).toBe(true);
    expect(statSync(clip).size).toBeGreaterThan(8_000);
    // Web Audio throws on a ramp to zero, and a cue should not outlast the spoken line.
    for (const [, from, to, at, len, gain] of g.cue ?? []) {
      expect(Math.min(from, to, len, gain)).toBeGreaterThan(0);
      expect(gain).toBeLessThan(0.4);
      expect(at + len).toBeLessThan(3);
    }
  }
});

test("only the four roles with a hand-made sound have no cue", () => {
  expect(ROLES.filter((r) => !roleGuides[r].cue)).toEqual(["villager", "seer", "doctor", "wolf"]);
});
