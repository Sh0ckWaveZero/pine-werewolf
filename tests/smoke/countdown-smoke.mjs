import { playNightPage } from "./night.mjs";
import { closeRunoff } from "./close-runoff.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1360, height: 800 } });
  p.on("console",m=>{if(m.type()==="error")console.log(m.text().slice(0,110))})
  p.on("pageerror", (e) => console.error(e.message));
  p.setDefaultTimeout(13000);
  await p.addInitScript(() => {
    window.tones = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.tones.push(this.frequency.value);
      return start.apply(this, args);
    };
  });
  await p.goto(process.env.ORIGIN || "http://127.0.0.1:3240/");
  await p.locator("b.on").waitFor({state:"attached"});
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("สร้างห้อง");
  await p.locator("input").fill("Countdown Test");
  for (const text of [
    "สร้างห้องเป็น Game Master",
    "เติมบอตให้ครบ 8 คน",
    "เริ่มเกม",
    "ข้ามบทนำ",
    "เริ่มช่วงกลางวัน",
    "เปิดโหวต",
    "ยืนยัน",
    "เปิดผลโหวต",
    "ยืนยัน",
  ])
    await click(text);
  // The bots vote at random, so the first vote can tie and open a runoff.
  await closeRunoff(p);
  await playNightPage(p);
  // The GM gets no pop-up card, only a highlighted replay button.
  await p.locator(".verdictReplay.fresh").waitFor();
  await p.locator(".clock.urgent").waitFor();
  await p.locator(".countDigit.far", { hasText: "10" }).waitFor();
  await click("พักเกม");
  await p.getByText("พักเกม", { exact: true }).first().waitFor();
  await p.locator(".countSound").click();
  assert.equal(
    await p.locator(".countSound").getAttribute("aria-pressed"),
    "false",
  );
  await click("เล่นต่อ");
  await p.locator(".countDigit").waitFor();
  await p.locator(".countSound").click();
  await p.locator(".countVignette").waitFor();
  await p.waitForTimeout(220);
  await p.screenshot({ path: "/tmp/ww-count-test.png" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(200);
  await p.screenshot({ path: "/tmp/ww-count-phone.png" });
  await p.locator(".countDigit", { hasText: "0" }).waitFor();
  await p.locator(".clock", { hasText: "หมดเวลา" }).waitFor();
  await click("เริ่มพูดคุย");
  await p.locator(".room.day").waitFor();
  assert.ok(await p.evaluate(() => window.tones.length >= 8));
  await click("เปิดโหวต");
  await click("ยืนยัน");
  await p.locator(".clock.warning").waitFor();
  await click("+30 วิ");
  await p.locator(".clock.warning").waitFor({ state: "detached" });
  console.log(
    "PASS pause, sound switch, last seconds, zero, auto advance, 30s and extension",
  );
} finally {
  const p = b.contexts()[0]?.pages()[0];
  if (await p?.getByTitle("ออกจากห้อง").count()) {
    await p.locator("dialog.verdictDialog[open] .verdictClose").click({ timeout: 1000 }).catch(() => {});
    await p.getByTitle("ออกจากห้อง").click();
    await p.getByRole("button", { name: "ยืนยัน", exact: true }).click();
  }
  await b.close();
}
