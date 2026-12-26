import { describe, expect, test } from "bun:test";
import { voiceCue } from "../src/shared/discord";

describe("voiceCue", () => {
  test("names who stays muted by day", () => {
    expect(voiceCue("day", ["มะลิ", "ต้น"]).title).toContain("มะลิ, ต้น");
    expect(voiceCue("vote", []).title).toBe("เปิดไมค์ทุกคน");
  });

  test("everyone is quiet from the deal to the morning and free again at the end", () => {
    for (const phase of ["intro", "deal", "night", "dawn", "hunt"])
      expect(voiceCue(phase, []).title).toBe("ปิดไมค์ทุกคน");
    expect(voiceCue("end", ["มะลิ"]).title).toBe("เปิดไมค์ทุกคน");
  });
});
