import { playNightPage } from "./night.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { closeRunoff } from "./close-runoff.mjs";
const origin = process.env.ORIGIN || "http://127.0.0.1:3449";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--disable-webgl"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 900 },
    reducedMotion: "no-preference",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.speechSynthesis.speak = (u) => {
      window.spoken = [u.lang, u.text];
    };
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const step = async (name) => {
    await click(name);
    await click("ยืนยัน");
  };
  p.setDefaultTimeout(18000);
  await p.goto(origin);
  await p.locator("b.on").waitFor();
  await click("สร้างห้อง");
  await p.locator("input").fill("Host");
  await click("สร้างห้องเป็น Game Master");
  await p.locator(".gmStart").waitFor();
  const code = await p.evaluate(() => JSON.parse(Object.values(sessionStorage).find((x) => x.includes("token"))).code);
  const player = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  player.setDefaultTimeout(18000);
  player.on("pageerror", (e) => errors.push(e.message));
  await player.goto(origin + "/?room=" + code);
  await player.locator("dialog input").first().fill("Player");
  await player.locator("dialog .gold").click();
  await player.locator(".readyGold").click();
  await click("เติมบอตให้ครบ 8 คน");
  // Gold buttons have dark words: pointing at one must not turn it dark.
  const keepsFill = async (button) => {
    const fill = () => button.evaluate((e) => getComputedStyle(e).backgroundColor + getComputedStyle(e).backgroundImage);
    await p.mouse.move(0, 0);
    await p.waitForTimeout(250);
    const before = await fill();
    await button.hover();
    await p.waitForTimeout(250);
    assert.equal(await fill(), before);
  };
  await p.locator(".teamEditor summary").click();
  await keepsFill(p.locator('.teamTabs [aria-selected="true"]'));
  await p.locator(".teamEditor summary").click();
  await keepsFill(p.locator(".seatSizer .on"));
  await click("เริ่มเกม");
  await click("ข้ามบทนำ");
  await click("เริ่มช่วงกลางวัน");
  await p.locator(".room.day").waitFor();
  await p.screenshot({ path: "/tmp/wwday.png" });
  await keepsFill(p.locator(".panel > .gold"));
  await step("เปิดโหวต");
  await step("เปิดผลโหวต");
  await closeRunoff(p);
  await p.locator(".skyChange.night[open]").waitFor();
  await click("ข้าม");
  await playNightPage(p);
  await p.locator(".skyChange.dawn[open]").waitFor();
  await click("ข้าม");
  const report = p.locator(".morningReport strong");
  await report.waitFor();
  await click("อ่านออกเสียง");
  assert.deepEqual(await p.evaluate(() => window.spoken), [
    "th-TH",
    await report.textContent(),
  ]);
  await click("ปิดแอนิเมชัน");
  await p.getByRole("button", { name: "เปิดแอนิเมชัน" }).waitFor();
  await p.screenshot({ path: "/tmp/wwdawn.png" });
  // A player's report waits for the verdict card, then passes. The GM's stays to be read out.
  const passing = player.locator(".morningReport.passing");
  await passing.waitFor({ state: "attached" });
  const news = await passing.textContent();
  await player.locator(".verdictDialog[open] .verdictClose").click();
  await player.waitForFunction(() => !document.querySelector("dialog[open]"));
  await player.screenshot({ path: "/tmp/wwdawn-player.png" });
  await player.waitForTimeout(3000);
  assert.equal(await passing.count(), 1, "time to read it");
  await passing.waitFor({ state: "detached" });
  assert.ok((await player.locator("aside").innerText()).includes(news), "the side panel keeps the news");
  await player.screenshot({ path: "/tmp/wwdawn-after.png" });
  assert.equal(await report.count(), 1, "the GM still has it");
  assert.deepEqual(errors, []);
  console.log(
    "PASS day, vote, both skippable transitions, dawn report, Thai speech request and motion preference",
  );
} finally {
  await browser.close();
}
