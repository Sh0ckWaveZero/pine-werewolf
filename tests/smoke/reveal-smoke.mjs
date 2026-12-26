import { chromium } from "playwright-core";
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
    await page.goto(process.env.ORIGIN || "http://127.0.0.1:3240");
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
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await p.locator(".deckStage").waitFor();
  await p.waitForTimeout(3500);
  await gm.screenshot({ path: "/tmp/shuffling.png" });
  await p.waitForTimeout(3150);
  await p.screenshot({ path: "/tmp/dealing.png" });
  await click(p, "แตะเพื่อพลิกการ์ด");
  await gm.getByText("เปิดแล้ว", { exact: true }).waitFor();
  await p.waitForTimeout(950);
  await gm.screenshot({ path: "/tmp/gm-cards.png" });
  await p.screenshot({ path: "/tmp/role-card.png" });
  await click(p, "รับทราบ");
  await click(gm, "ข้ามไปพูดคุย");
  await p.locator(".room.day").waitFor();
  await p.locator("dialog.roleTour").waitFor({ state: "detached" });
  await p.getByRole("button", { name: "ดูการ์ดของฉัน" }).click();
  await p.locator(".tarot").waitFor();
  await click(p, "ปิดการ์ด");
  console.log("PASS deal, flip, GM status, ack, opening day and review");
} finally {
  await browser.close();
}
