import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl"],
});
try {
  const gm = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const page of [gm, p]) {
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(process.env.ORIGIN || "http://127.0.0.1:3220");
    await page.locator("b.on").waitFor();
  }
  const click = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("Host");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await click(p, "เข้าร่วมห้อง");
  await p.locator("input").first().fill("Test");
  await p.locator("input").last().fill(code);
  await click(p, "เข้าห้อง");
  await click(p, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  const t = Date.now();
  await click(gm, "เริ่มเกม");
  await p.locator(".prologue").waitFor();
  assert.equal(await p.locator(".skipIntro").count(), 0);
  await gm.waitForTimeout(1600);
  await gm.screenshot({ path: "/tmp/intro-wide.png" });
  await p.reload();
  await p.locator(".prologue").waitFor();
  await p.getByText(/สองคนในวง/).waitFor();
  await p.waitForTimeout(850);
  await p.screenshot({ path: "/tmp/intro-phone.png" });
  await Promise.all(
    [gm, p].map((page) => page.locator(".room.deal").waitFor()),
  );
  assert.ok(Date.now() - t >= 6900 && Date.now() - t < 9000);
  console.log("PASS intro auto deal + player reload", Date.now() - t);
  await click(gm, "เริ่มช่วงกลางวัน");
  await gm.locator(".room.day").waitFor();
  await gm.getByTitle("ออกจากห้อง").click();
  await click(gm, "ยืนยัน");
  await p.locator("main.home").waitFor();
} finally {
  await browser.close();
}
