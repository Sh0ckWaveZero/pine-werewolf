// The GM introduces the roles on day one: players follow the same card, and only the GM sees the words to say.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl", "--mute-audio"] });
try {
  const open = async (viewport) => {
    const p = await browser.newPage({ viewport });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(process.env.ORIGIN || "http://127.0.0.1:3210");
    await p.locator("b.on").waitFor();
    return p;
  };
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const gm = await open({ width: 1360, height: 800 });
  const p = await open({ width: 390, height: 844 });
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent()).trim().split(" ")[1];
  await click(p, "เข้าร่วมห้อง");
  await p.locator("input").first().fill("Guest");
  await p.locator("input").last().fill(code);
  await click(p, "เข้าห้อง");
  await click(p, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  // The deal plays for about nine seconds before this unlocks.
  await gm.getByRole("button", { name: "เริ่มช่วงกลางวัน", exact: true }).click({ timeout: 30000 });
  await gm.waitForTimeout(3500);
  await gm.screenshot({ path: "/tmp/tour-button.png" });
  await click(gm, "แนะนำบท");
  await p.locator("dialog.roleTour").waitFor();
  await gm.locator(".tourScript", { hasText: "ยินดีต้อนรับ" }).waitFor();
  const seen = [];
  for (;;) {
    await click(gm, "ถัดไป");
    const title = gm.locator("#tourTitle");
    await gm.waitForFunction((old) => document.querySelector("#tourTitle").textContent !== old, seen.at(-1) ?? "แนะนำบทในเกมนี้");
    const name = await title.textContent();
    await p.locator("#tourTitle", { hasText: name }).waitFor();
    assert.equal(await p.locator(".tourScript").count(), 0);
    const text = await gm.locator("dialog.roleTour").innerText();
    assert.ok(!/Guest|BOT/.test(text), "a player's name is on the card");
    if (name === "ครบทุกบทแล้ว") break;
    seen.push(name);
    if (seen.length === 2) {
      await gm.waitForTimeout(400);
      await gm.screenshot({ path: "/tmp/tour-gm.png" });
      await p.screenshot({ path: "/tmp/tour-player.png" });
      await gm.setViewportSize({ width: 390, height: 844 });
      await gm.waitForTimeout(300);
      await gm.screenshot({ path: "/tmp/tour-gm-phone.png" });
      await gm.setViewportSize({ width: 1360, height: 800 });
      // A player may put the card away and come back to it, and a reload lands on the same step.
      await click(p, "ซ่อนการแนะนำบท");
      await click(p, "ดูการแนะนำบท");
      await gm.reload();
      await gm.locator("#tourTitle", { hasText: name }).waitFor();
    }
  }
  assert.deepEqual([...seen].sort(), ["ชาวบ้าน", "ผู้หยั่งรู้", "บอดี้การ์ด", "หมาป่า"].sort());
  await click(gm, "เริ่มพูดคุย");
  await p.locator("dialog.roleTour").waitFor({ state: "detached" });
  await p.locator(".clock", { hasText: /^(3:00|2:5\d)$/ }).waitFor();
  console.log("PASS the role introduction is shared, private for the GM's words, and starts the clock afresh");
} finally {
  await browser.close();
}
