import { describe, expect, test } from "bun:test";
import { type Mic, mutesAll, talkStep, voiceCue } from "../src/shared/discord";

describe("voiceCue", () => {
  test("names who stays muted by day", () => {
    expect(voiceCue("day", ["มะลิ", "ต้น"]).title).toContain("มะลิ, ต้น");
    expect(voiceCue("vote", []).title).toBe("เปิดไมค์ทุกคน");
  });

  test("the living hear the GM say who died", () => {
    for (const phase of ["dawn", "hunt"]) expect(voiceCue(phase, ["มะลิ"])).toEqual(voiceCue("day", ["มะลิ"]));
  });

  test("everyone is quiet for the deal and the night, and free again at the end", () => {
    for (const phase of ["intro", "deal", "night"])
      expect(voiceCue(phase, []).title).toBe("ปิดไมค์ทุกคน");
    expect(voiceCue("end", ["มะลิ"]).title).toBe("เปิดไมค์ทุกคน");
  });
});

describe("the one button for everyone", () => {
  const mic = (id: string, muted: boolean, more: Partial<Mic> = {}): Mic => ({ id, discord: id, muted, busy: false, ...more });
  const next = (phase: string, mics: Mic[], left: string[] = [], silent: string[] = []) =>
    mutesAll(phase, mics, left, silent) ? "mute" : "open";

  test("at night it mutes until all are muted, then opens", () => {
    expect(next("night", [mic("a", false), mic("dead", true)])).toBe("mute");
    expect(next("night", [mic("a", true), mic("dead", true)])).toBe("open");
  });
  test("someone who left or cannot be reached does not hold it back", () => {
    const rest = [mic("a", true), mic("b", false, { discord: undefined })];
    expect(next("night", [...rest, mic("gone", false)], ["gone"])).toBe("open");
    expect(next("night", [...rest, mic("away", false, { error: "notInVoice" })])).toBe("open");
  });
  test("by day it opens the living, then offers the night's mute while the dead stay muted", () => {
    expect(next("dawn", [mic("a", true), mic("dead", true)], [], ["dead"])).toBe("open");
    expect(next("vote", [mic("a", false), mic("dead", true)], [], ["dead"])).toBe("mute");
  });
  test("at the end the dead are opened too", () => {
    expect(next("end", [mic("a", false), mic("dead", true)], [], ["dead"])).toBe("open");
  });
});

describe("talkStep", () => {
  const seat = (id: string, muted: boolean, extra: Partial<Mic> = {}): Mic => ({ id, discord: id, muted, busy: false, ...extra });

  test("opens the awake role until only that role can hear, then offers to end it", () => {
    expect(talkStep([seat("wolf", true), seat("seer", true)], ["wolf"], [])).toBe("open");
    expect(talkStep([seat("wolf", false), seat("seer", false)], ["wolf"], [])).toBe("open");
    expect(talkStep([seat("wolf", false), seat("seer", true)], ["wolf"], [])).toBe("mute");
  });

  test("someone outside the voice channel hears nothing, a failed mute may", () => {
    expect(talkStep([seat("wolf", false), seat("seer", false, { error: "notInVoice" })], ["wolf"], [])).toBe("mute");
    expect(talkStep([seat("wolf", false), seat("seer", false, { error: "failed" })], ["wolf"], [])).toBe("open");
    expect(talkStep([seat("wolf", false, { error: "notInVoice" })], ["wolf"], [])).toBe("open");
  });

  test("a role held by a bot still lets the GM silence the last one", () => {
    expect(talkStep([seat("wolf", false), seat("seer", true)], [], [])).toBe("mute");
    expect(talkStep([seat("wolf", true), seat("seer", true)], [], [])).toBeUndefined();
    expect(talkStep([seat("wolf", true)], ["wolf"], ["wolf"])).toBeUndefined();
  });
});
