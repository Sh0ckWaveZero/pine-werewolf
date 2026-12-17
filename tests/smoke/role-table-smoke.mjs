import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl", "--mute-audio"],
});
try {
  async function open() {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await p.addInitScript(() => {
      window.sounds = [];
      for (const type of [OscillatorNode, AudioBufferSourceNode]) {
        const start = type.prototype.start;
        type.prototype.start = function (...args) {
          window.sounds.push(type.name);
          return start.apply(this, args);
        };
      }
    });
    await p.goto((process.env.ORIGIN || "http://127.0.0.1:3240") + "/");
    await p.locator("b.on").waitFor();
    return p;
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const gm = await open();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  const players = await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      const p = await open();
      await click(p, "เข้าร่วมห้อง");
      await p
        .locator("input")
        .first()
        .fill("Seat " + (i + 1));
      await p.locator("input").last().fill(code);
      await click(p, "เข้าห้อง");
      await click(p, "พร้อมเล่น");
      return p;
    }),
  );
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  const roles = await Promise.all(
    players.map(async (p) => {
      await p.locator(".deckBack.full").waitFor();
      await p.evaluate(() => (window.sounds = []));
      await click(p, "แตะเพื่อพลิกการ์ด");
      await p.locator(".tarot").waitFor();
      const role = (await p.locator(".tarot").getAttribute("class"))
        .split(" ")
        .find((c) => !["tarot", "holoCard", "holoLive"].includes(c));
      await p.waitForTimeout(850);
      assert.ok(await p.evaluate(() => window.sounds.length >= 3));
      await p
        .locator(".tarot")
        .screenshot({ path: "/tmp/card-" + role + ".png" });
      return role;
    }),
  );
  assert.deepEqual(roles.sort(), [
    "doctor",
    "seer",
    "villager",
    "villager",
    "villager",
    "villager",
    "wolf",
    "wolf",
  ]);
  await gm.locator(".room.day").waitFor({ timeout: 24000 });
  console.log(
    "PASS all four roles, local sound scheduling, timeout into the opening day",
  );
} finally {
  await browser.close();
}
