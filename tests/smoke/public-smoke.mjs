import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const origin = process.env.ORIGIN;
if (!origin?.startsWith("https://")) throw Error("Set HTTPS ORIGIN");
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl"],
});
try {
  const gm = await browser.newPage();
  const player = await browser.newPage();
  for (const p of [gm, player]) p.setDefaultTimeout(12000);
  await gm.goto(origin);
  await gm.locator("b.on").waitFor();
  await gm.getByText("สร้างห้อง", { exact: true }).click();
  await gm.locator("input").fill("GM");
  await gm.getByText("สร้างห้องเป็น Game Master", { exact: true }).click();
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await player.goto(origin + "/?room=" + code);
  await player.locator("input").first().fill("Guest");
  await player.getByText("เข้าห้อง", { exact: true }).click();
  await player.getByText("พร้อมเล่น", { exact: true }).click();
  await gm.getByText("Guest", { exact: true }).waitFor();
  await gm.getByText("เติมบอตให้ครบ 8 คน", { exact: true }).click();
  await gm.getByText("เริ่มเกม", { exact: true }).click();
  await player.locator(".room.deal").waitFor();
  assert.ok(await gm.evaluate(() => window.isSecureContext));
  console.log("PASS HTTPS Chrome host, join by link, ready, start, deal");
  await gm.getByTitle("ออกจากห้อง").click();
  await gm.getByRole("button", { name: "ยืนยัน", exact: true }).click();
  await player.locator("main.home").waitFor();
} finally {
  await browser.close();
}
