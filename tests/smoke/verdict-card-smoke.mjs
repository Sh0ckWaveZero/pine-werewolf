import { playNightPage } from "./night.mjs";
import { chromium } from "playwright-core";
import { closeRunoff } from "./close-runoff.mjs";
import assert from "node:assert/strict";

// The verdict card: a player's opens by itself, the GM's only on request, and both turn and close.
const origin = process.env.ORIGIN || "http://127.0.0.1:3210";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl"],
});
try {
  const gm = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  for (const page of [gm, guest]) {
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto(origin);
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
  await guest.goto(origin + "/?room=" + code);
  await guest.locator("input").first().fill("Guest");
  await click(guest, "เข้าห้อง");
  await click(guest, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await gm.locator("section.deal").waitFor();
  await gm.waitForTimeout(9300);
  await click(gm, "เริ่มช่วงกลางวัน");
  await guest.locator(".room.day").waitFor();
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await guest.locator(".room.vote").waitFor();
  // The guest votes for the first other seat and locks it. The bots vote at once, so the GM can close the vote with one tap.
  await guest.locator(".seat:not(.self) > button").first().click();
  await click(guest, "ยืนยัน");
  await click(guest, "ยืนยันโหวต");
  await gm.locator(".phaseGuide", { hasText: "ทุกคนยืนยันครบแล้ว" }).waitFor();
  await click(gm, "เปิดผลโหวต");
  await closeRunoff(gm);

  // A player's card opens by itself.
  const card = guest.locator("dialog.verdictDialog[open]");
  await card.waitFor({ timeout: 10000 });
  // The GM gets no card during the game, only the replay button, which opens the same card.
  assert.equal(await gm.locator("dialog.verdictDialog[open]").count(), 0);
  await click(gm, "เปิดการ์ดผลรอบนี้");
  const gmCard = gm.locator("dialog.verdictDialog[open]");
  await gmCard.waitFor();
  await gmCard.locator(".verdictBack").click();
  await gmCard.locator(".verdictCard").waitFor();
  await gmCard.getByRole("button", { name: /^รับทราบ/ }).click();
  await gmCard.waitFor({ state: "detached" });
  // The player turns the card and confirms it.
  await card.locator(".verdictBack").click();
  await card.locator(".verdictCard").waitFor();
  await card.getByRole("button", { name: /^รับทราบ/ }).click();
  await card.waitFor({ state: "detached" });

  // The night's result opens the card again, and the cross closes it.
  await playNightPage(gm);
  await guest.locator(".room.dawn").waitFor();
  await card.waitFor({ timeout: 10000 });
  await card.locator(".verdictClose").click();
  await card.waitFor({ state: "detached" });
  console.log(
    "PASS verdict card opens by itself for a player and on request for the GM, turns, confirms and closes",
  );
} finally {
  await browser.close();
}
