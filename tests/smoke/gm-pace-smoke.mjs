// When the clock runs out the phase waits for the GM, who then moves on with one tap.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl", "--mute-audio"] });
try {
  const open = async (viewport) => {
    const p = await browser.newPage({ viewport });
    p.setDefaultTimeout(14000);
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
  await click(gm, "เริ่มช่วงกลางวัน");
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  // The seat a player picks stands out from the others, and the mark follows a change of mind.
  const line = (seat) => seat.locator("> button").first().evaluate((e) => getComputedStyle(e).boxShadow);
  for (const i of [1, 3]) {
    const seat = p.locator(".seat.target").nth(i);
    await seat.locator("> button").first().click();
    await click(p, "ยืนยัน");
    await p.locator(".seat.target").nth(i).and(p.locator(".picked")).waitFor();
    assert.equal(await p.locator(".seat.picked").count(), 1);
    await p.mouse.move(2, 2);
    await p.waitForTimeout(400);
    assert.match(await line(seat), /3px/);
    assert.ok(!/3px/.test(await line(p.locator(".seat.target").nth(2))));
  }
  await p.screenshot({ path: "/tmp/picked.png" });
  for (const page of [gm, p]) await page.locator(".clock", { hasText: "หมดเวลา" }).waitFor({ timeout: 34000 });
  await gm.locator(".countDigit.zero").waitFor();
  await gm.locator(".phaseGuide", { hasText: "ปรับไมค์ใน Discord ให้พร้อม แล้วกดเปิดผลโหวต" }).waitFor();
  await gm.waitForTimeout(1500);
  if (!(await p.locator(".room.vote").count())) throw Error("the vote ended without the GM");
  await gm.screenshot({ path: "/tmp/time-up-gm.png" });
  await p.screenshot({ path: "/tmp/time-up-player.png" });
  await click(gm, "เปิดผลโหวต");
  await gm.locator(".room.night, .phaseName:has-text('โหวตใหม่')").first().waitFor();
  console.log("PASS a finished clock waits for the GM, who moves on with one tap");
} finally {
  await browser.close();
}
