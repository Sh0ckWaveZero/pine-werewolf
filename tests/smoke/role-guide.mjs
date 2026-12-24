/** The guide and bundled neural voice of every role in "วิธีเล่น", then on a player's own card. SHOT=<dir> saves pictures. */
import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--disable-webgl"] });
const shot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` });
const check = (ok, what) => {
  if (!ok) throw new Error(what);
};
try {
  const errors = [];
  const open = async (width, height, failAudio = false) => {
    const page = await (await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" })).newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => errors.push(e.message));
    // Track Audio instances created by the page so we can verify every role plays its own MP3 clip, one at a time.
    await page.addInitScript((failAudio) => {
      window.played = [];
      window.audioItems = [];
      const RealAudio = window.Audio;
      window.Audio = class MockAudio extends RealAudio {
        constructor(src) {
          super(src);
          this._src = src;
          window.audioItems.push(this);
        }
        play() {
          window.played.push(this._src);
          if (failAudio) return Promise.reject(new Error("blocked"));
          return Promise.resolve();
        }
        pause() {
          this._paused = true;
        }
      };
      window.finishLatestAudio = () => {
        const last = window.audioItems[window.audioItems.length - 1];
        last?.onended?.(new Event("ended"));
      };
    }, failAudio);
    await page.goto(process.env.ORIGIN || "http://127.0.0.1:3240");
    await page.locator("b.on").waitFor();
    return page;
  };
  const click = (page, name) => page.getByRole("button", { name, exact: true }).click();

  const p = await open(390, 844);
  await click(p, "วิธีเล่น");
  const items = p.locator("details.roleGuide");
  check((await items.count()) === 28, "28 guides");
  await items.evaluateAll((all) => all.forEach((d) => (d.open = true)));
  const voices = p.locator(".roleGuide .voiceButton");
  await voices.nth(27).waitFor();
  for (let i = 0; i < 28; i++) await voices.nth(i).click();
  const played = await p.evaluate(() => window.played);
  check(
    new Set(played).size === 28 && played.every((s) => /^\.\/assets\/voices\/[a-z]+\.mp3$/.test(s)),
    "28 different bundled MP3 clips",
  );
  // Confirm every generated MP3 actually returns 200 audio/mpeg from the server.
  for (const src of played) {
    const res = await p.request.get(new URL(src, p.url()).href);
    check(res.status() === 200 && /audio\/mpeg|audio\/mp3/.test(res.headers()["content-type"] || ""), `bad asset ${src}: ${res.status()}`);
  }
  await p.waitForTimeout(50);
  check((await p.getByRole("button", { name: /^หยุดเสียง/ }).count()) === 1, "one voice at a time");
  await p.evaluate(() => window.finishLatestAudio());
  await p.getByRole("button", { name: /^หยุดเสียง/ }).waitFor({ state: "detached" });
  check(!(await p.locator(".voiceProblem").allTextContents()).join(""), "stopping a voice is not a problem");
  await items.evaluateAll((all) => all.forEach((d, i) => (d.open = i === 1)));
  await items.nth(0).scrollIntoViewIfNeeded();
  await shot(p, "guide-list");
  await click(p, "เข้าใจแล้ว");

  const broken = await open(390, 844, true);
  await click(broken, "วิธีเล่น");
  await broken.locator("details.roleGuide summary").first().click();
  await broken.locator(".voiceButton").first().click();
  await broken.getByText("เล่นเสียงพากย์ไม่สำเร็จ", { exact: false }).waitFor();

  const gm = await open(1360, 800);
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
  await p.evaluate(() => (window.played.length = 0));
  await click(p, "แตะเพื่อพลิกการ์ด");
  await p.locator(".voiceButton").waitFor();
  await p.waitForTimeout(900);
  check(!(await p.evaluate(() => window.played.length)), "the card never speaks by itself");
  for (const [w, h] of [[390, 844], [360, 640], [1360, 800]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(150);
    await shot(p, "guide-deal-" + w);
    const bottom = await p.locator(".dealFoot button").evaluate((b) => b.getBoundingClientRect().bottom);
    console.log(w + "x" + h, "acknowledge button ends at", Math.round(bottom));
    check(bottom <= h || (await p.evaluate(() => document.scrollingElement.scrollHeight > innerHeight)), "acknowledge is reachable");
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".voiceButton").click();
  check((await p.evaluate(() => window.played.length)) === 1, "the card speaks when asked");
  await click(p, "คู่มือบทนี้");
  await p.locator(".cardGuide").waitFor();
  await shot(p, "guide-card");
  await click(p, "ดูการ์ด");
  await p.locator(".tarot").waitFor();
  await click(p, "รับทราบ");
  await p.locator(".room.day").waitFor();
  await p.getByRole("button", { name: /ดูการ์ด ·/ }).click();
  await p.locator(".roleDialog .voiceButton").waitFor();
  await shot(p, "guide-review");
  if (process.env.AXE) {
    await p.addScriptTag({ path: process.env.AXE });
    console.log("axe", await p.evaluate(async () => (await axe.run()).violations.map((v) => v.id + v.nodes[0].target).join() || 0));
  }
  await click(p, "ปิดการ์ด");
  check(!errors.length, errors.join());
  console.log("PASS guides, bundled voices, asset 200s, one at a time, playback error, own card");
} finally {
  await browser.close();
}
