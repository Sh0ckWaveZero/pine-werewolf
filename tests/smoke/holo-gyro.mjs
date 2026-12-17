// Turning the phone must move the foil and tilt the card (device orientation events).
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const origin = process.env.ORIGIN || "http://127.0.0.1:3240";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl"] });
try {
  const gm = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const page of [gm, p]) {
    page.setDefaultTimeout(15000);
    await page.goto(origin);
    await page.locator("b.on").waitFor();
  }
  const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("Host");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent()).trim().split(" ")[1];
  await click(p, "เข้าร่วมห้อง");
  await p.locator("input").first().fill("Test");
  await p.locator("input").last().fill(code);
  await click(p, "เข้าห้อง");
  await click(p, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await p.getByRole("button", { name: "แตะเพื่อพลิกการ์ด", exact: true }).tap();
  await p.locator(".tarot.holoCard").waitFor();
  const turn = async (beta, gamma, n = 40) => {
    for (let i = 0; i < n; i++) {
      await p.evaluate(
        ([beta, gamma]) =>
          window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: 0, beta, gamma })),
        [beta, gamma],
      );
      await p.waitForTimeout(8);
    }
  };
  const read = () =>
    p.locator(".tarot.holoCard").evaluate((el) => ({
      px: parseFloat(el.style.getPropertyValue("--pointer-x")),
      py: parseFloat(el.style.getPropertyValue("--pointer-y")),
      ry: parseFloat(el.style.getPropertyValue("--ry")),
    }));
  await turn(50, 0); // neutral pose
  await turn(50, 20);
  await p.waitForTimeout(150);
  const right = await read();
  assert.ok(right.px > 75, "rolling right moves the foil right: " + right.px);
  assert.ok(right.ry > 8, "rolling right tilts the card: " + right.ry);
  await turn(50, -20, 60);
  await p.waitForTimeout(150);
  const left = await read();
  assert.ok(left.px < 25, "rolling left moves the foil left: " + left.px);
  await turn(70, -20);
  await p.waitForTimeout(150);
  const down = await read();
  assert.ok(down.py > 75, "pitching forward moves the foil down: " + down.py);
  console.log("PASS phone rotation drives the holographic card", { right, left, down });
} finally {
  await browser.close();
}
