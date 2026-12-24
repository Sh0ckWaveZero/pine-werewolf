import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const origin = process.env.ORIGIN || "http://127.0.0.1:3240";
  const gm = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const page of [gm, mobile]) {
    page.setDefaultTimeout(10000);
    await page.goto(origin);
    await page.locator("b.on").waitFor();
  }
  const click = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await click(mobile, "เข้าร่วมห้อง");
  await mobile.locator("input").first().fill("Player");
  await mobile.locator("input").last().fill(code);
  await click(mobile, "เข้าห้อง");

  const gmInput = gm.locator("aside form input");
  for (const message of ["first", "second"]) {
    await gmInput.fill(message);
    await gmInput.press("Enter");
    await mobile
      .locator(".chatRow")
      .filter({ hasText: message })
      .waitFor({ state: "attached" });
  }
  const toggle = mobile.getByRole("button", { name: /เปิดแชต/ });
  await toggle.locator(".unreadBadge").filter({ hasText: "2" }).waitFor();
  await toggle.click();
  await mobile.locator('.mobileChatSheet[data-open="true"]').waitFor();
  assert.equal(await mobile.evaluate(() => getComputedStyle(document.body).overflow), "hidden", "page behind the chat must not scroll");
  await assert.doesNotReject(() => toggle.locator(".unreadBadge").waitFor({ state: "detached" }));

  const mobileInput = mobile.locator("aside form input");
  await mobileInput.fill("draft survives");
  await mobileInput.fill("mobile reply");
  await mobileInput.press("Enter");
  await gm.locator(".chatRow").filter({ hasText: "mobile reply" }).waitFor();
  await mobileInput.fill("draft survives");
  await click(mobile, "ปิดแชต");
  await toggle.click();
  await mobile.locator('.mobileChatSheet[data-open="true"]').waitFor();
  assert.equal(await mobileInput.inputValue(), "draft survives");
  assert.equal(await gm.locator(".chatRow").count(), 3);
  // Tapping outside the sheet closes it and frees the page again.
  await mobile.mouse.click(195, 60);
  await mobile.locator('.mobileChatSheet[data-open="false"]').waitFor({ state: "attached" });
  assert.notEqual(await mobile.evaluate(() => getComputedStyle(document.body).overflow), "hidden");
  // A message that arrives while the sheet is closed is unread. One that arrives while the
  // sheet is open is already read when the sheet closes; the next one after that is unread.
  await gmInput.fill("while closed");
  await gmInput.press("Enter");
  await toggle.locator(".unreadBadge").filter({ hasText: "1" }).waitFor();
  await toggle.click();
  await mobile.locator('.mobileChatSheet[data-open="true"]').waitFor();
  await gmInput.fill("while open");
  await gmInput.press("Enter");
  await mobile.locator(".chatRow").filter({ hasText: "while open" }).waitFor({ state: "attached" });
  await click(mobile, "ปิดแชต");
  await mobile.locator('.mobileChatSheet[data-open="false"]').waitFor({ state: "attached" });
  assert.equal(await toggle.locator(".unreadBadge").count(), 0, "a message read in the open sheet stays read");
  await gmInput.fill("after close");
  await gmInput.press("Enter");
  await toggle.locator(".unreadBadge").filter({ hasText: "1" }).waitFor();
  // GM info is out of the player page on phones and opens from the crown icon.
  const host = mobile.locator(".mobileChatSheet .host");
  assert.equal(await host.isVisible(), false, "GM tile must not crowd the player page");
  await click(mobile, "เปิดข้อมูล GM");
  await mobile.locator('.mobileChatSheet[data-info="true"]').waitFor();
  assert.equal(await host.isVisible(), true);
  assert.equal(await mobile.locator(".mobileChatSheet .log").isVisible(), false);
  await click(mobile, "ปิดข้อมูล GM");
  await mobile.locator('.mobileChatSheet[data-info="false"]').waitFor({ state: "attached" });
  assert.equal(await host.isVisible(), false);
  // The Game Master keeps the same info inline.
  assert.equal(await gm.locator(".mobileInfoToggle").count(), 0);
  console.log("PASS mobile chat unread, read, reply, and draft retention, including what counts as unread");
} finally {
  await browser.close();
}
