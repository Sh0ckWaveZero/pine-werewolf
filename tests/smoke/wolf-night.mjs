import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--disable-webgl",
    "--mute-audio",
  ],
});
try {
  async function open() {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(process.env.ORIGIN || "http://127.0.0.1:3240/");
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
  await gm.locator(".dealThumb").first().waitFor();
  assert.equal(await gm.locator(".dealThumb").count(), 8);
  await gm.screenshot({ path: "/tmp/gm-role-list.png" });
  await gm.getByRole("button", { name: "เริ่มช่วงกลางวัน", exact: true }).click();
  await Promise.all(players.map((p) => p.locator(".room.day").waitFor()));
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(players.map((p) => p.locator(".room.vote").waitFor()));
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(players.map((p) => p.locator(".room.night").waitFor()));
  // Nobody voted, so the tie verdict card pops up for players; close it.
  for (const p of players)
    await p.locator("dialog.verdictDialog[open] .verdictClose").click({ timeout: 4000 }).catch(() => {});
  const wolves = [],
    others = [];
  for (const p of players)
    ((await p.locator(".self .seatRole.wolf").count()) ? wolves : others).push(
      p,
    );
  console.log("wolves", wolves.length);
  assert.equal(wolves.length, 2);
  const say = async (p, text) => {
    await p.locator("aside form input").fill(text);
    await p.locator("aside form button").click();
  };
  for (const p of wolves) {
    await p.locator(".packNote", { hasText: "อย่าพูดใน Discord" }).waitFor();
    await p.getByRole("button", { name: /เปิดแชต/ }).click();
  }
  await say(wolves[0], "pack only");
  await wolves[1].locator(".chatBubble", { hasText: "pack only" }).waitFor();
  const openChat = gm.getByRole("button", { name: /เปิดแชต/ });
  if (await openChat.isVisible()) await openChat.click();
  await say(gm, "from the GM");
  for (const p of wolves) await p.locator(".chatBubble", { hasText: "from the GM" }).waitFor();
  await gm.waitForTimeout(300);
  for (const p of others) {
    assert.equal(await p.locator(".chatBubble").count(), 0);
    assert.equal(await p.locator(".packNote").count(), 0);
  }
  console.log("PASS wolves and the GM share the secret chat and nobody else sees it");
} finally {
  await browser.close();
}
