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
  await click("เติมบอตให้ครบ 8 คน");
  await click("เริ่มเกม");
  await click("ข้ามบทนำ");
  await click("เริ่มช่วงกลางวัน");
  await p.locator(".room.day").waitFor();
  await p.screenshot({ path: "/tmp/wwday.png" });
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
  await click("แอนิเมชัน · เปิด");
  await p.getByRole("button", { name: "แอนิเมชัน · ปิด" }).waitFor();
  await p.screenshot({ path: "/tmp/wwdawn.png" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS day, vote, both skippable transitions, dawn report, Thai speech request and motion preference",
  );
} finally {
  await browser.close();
}
