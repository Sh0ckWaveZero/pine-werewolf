// The phone's chat sheet can be resized by dragging, by keyboard and by button, and remembers its height.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--disable-webgl"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const p = await context.newPage();
  p.setDefaultTimeout(12000);
  await p.goto(process.env.ORIGIN || "http://127.0.0.1:3240/");
  await p.locator("b.on").waitFor();
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("สร้างห้อง");
  await p.locator("input").fill("GM");
  await click("สร้างห้องเป็น Game Master");
  await click("เปิดแชต");
  const sheet = p.locator(".mobileChatSheet");
  const grip = p.getByRole("separator", { name: "ความสูงหน้าต่างแชต" });
  const height = async () => Math.round((await sheet.boundingBox()).height);
  const drag = async (dy) => {
    const box = await grip.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + 12);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2, box.y + 12 + dy, { steps: 6 });
    await p.mouse.up();
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 6, `${a} is not near ${b}`);

  for (let i = 0; i < 14; i++) {
    await p.locator("aside form input").fill("ข้อความ " + i);
    await p.locator("aside form input").press("Enter");
    await p.waitForTimeout(i % 4 === 3 ? 900 : 60);
  }
  const start = await height();
  near(start, 844 * 0.6);
  await p.screenshot({ path: "/tmp/chat-default.png" });
  await drag(-150);
  near(await height(), start + 150);
  await drag(1000 - 844 + 90);
  near(await height(), Math.max(start + 150 - 246, 844 * 0.35));
  const atEnd = () => p.locator(".log").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight < 24);
  assert.ok(await atEnd(), "the newest message stays in view");
  assert.ok(await p.locator("aside form").isVisible());

  await grip.focus();
  await p.keyboard.press("End");
  near(await height(), 844 * 0.92);
  await p.screenshot({ path: "/tmp/chat-tall.png" });
  await p.keyboard.press("ArrowDown");
  near(await height(), 844 * 0.87);
  assert.equal(await grip.getAttribute("aria-valuenow"), "87");
  await click("ย่อแชต");
  near(await height(), 844 * 0.6);
  await click("ขยายแชต");
  near(await height(), 844 * 0.92);

  // Remembered after a reload; pulled right down, it closes and keeps the old height.
  await p.reload();
  await click("เปิดแชต");
  near(await height(), 844 * 0.92);
  await drag(700);
  await p.locator('.mobileChatSheet[data-open="false"]').waitFor({ state: "attached" });
  await click("เปิดแชต");
  near(await height(), 844 * 0.92);
  await click("ปิดแชต");

  await p.setViewportSize({ width: 1280, height: 800 });
  assert.equal(await p.locator(".chatGrip").isVisible(), false, "the side panel has no grip");
  assert.equal(await p.locator(".chatExpand").isVisible(), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollHeight), 800);
  console.log("PASS chat sheet resizes by drag, keyboard and button");
} finally {
  await browser.close();
}
