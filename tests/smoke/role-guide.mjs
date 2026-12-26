/** The lazy role catalog (search, team chips, lazy thumbs, single-open accordion) and bundled voice clips. */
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
    // Track Audio instances so we verify lazy single-clip playback and error states.
    await page.addInitScript((failAudio) => {
      window.played = [];
      window.audioItems = [];
      const RealAudio = window.Audio;
      window.Audio = class MockAudio extends RealAudio {
        constructor(src) {
          super(src);
          this._src = src || "";
          window.audioItems.push(this);
        }
        set src(val) {
          this._src = val;
        }
        get src() {
          return this._src;
        }
        play() {
          window.played.push(this._src);
          if (failAudio) return Promise.reject(new Error("blocked"));
          return Promise.resolve();
        }
        pause() {
          this._paused = true;
        }
        removeAttribute(name) {
          if (name === "src") this._src = "";
        }
        load() {}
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
  const voiceRequests = [];
  p.on("request", (req) => {
    if (/\/assets\/voices\//.test(req.url())) voiceRequests.push(req.url());
  });
  await click(p, "วิธีเล่น");
  const body = p.locator(".rulesBody");
  const top = () => body.evaluate((b) => b.scrollTop);
  check((await top()) === 0, "the guide opens at the top");
  await p.waitForTimeout(300);
  await shot(p, "guide-rules");
  const done = p.locator(".rulesFoot button");
  const doneTop = async () => {
    const box = await done.boundingBox();
    check(box.y + box.height <= p.viewportSize().height, "the done button is on screen");
    return box.y;
  };
  const before = await doneTop();
  await body.evaluate((b) => b.scrollTo(0, 9999));
  check((await doneTop()) === before, "the done button stays put while scrolling");
  await p.getByRole("button", { name: /^บทบาท/ }).click();
  const items = p.locator("details.roleGuide");
  await items.nth(27).waitFor();
  check((await items.count()) === 28, "28 guides");
  check((await top()) === 0, "the roles tab starts at the top");
  // The pointer is still on the tab, so this also covers the hover colour.
  await p.waitForTimeout(300);
  const [picked, chip] = await p.evaluate(() =>
    [".rulesTabs [aria-pressed=true]", ".roleChip[aria-pressed=true]"].map((q) => getComputedStyle(document.querySelector(q)).backgroundColor),
  );
  check(picked === chip, "the selected tab stays gold under the pointer: " + picked);
  await shot(p, "guide-roles");
  for (const [w, h] of [[360, 640], [1440, 900]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(150);
    check(await body.evaluate((b) => b.scrollWidth <= b.clientWidth), "no sideways scroll at " + w);
    await doneTop();
    const bar = await p.evaluate(() => {
      const [modal, tools] = [".rulesModal", ".roleTools"].map((q) => document.querySelector(q));
      return getComputedStyle(modal).backgroundColor === getComputedStyle(tools).backgroundColor && tools.offsetWidth >= tools.closest(".rulesBody").clientWidth;
    });
    check(bar, "the search bar blends into the window at " + w);
    const tab = await p.locator(".rulesTabs button").last().boundingBox();
    const heading = await p.locator("#rulesTitle").boundingBox();
    check(tab.y >= heading.y + heading.height && tab.height < 50, "tabs sit on one line under the title at " + w);
    if (w === 1440) check((await p.locator(".rulesModal").boundingBox()).width > 1000, "wide on desktop");
    await shot(p, "guide-roles-" + w);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  check(voiceRequests.length === 0, "no MP3 fetched before tapping play");

  // Off-screen rows must not eagerly mount their sprite sheets at the same time.
  const lazyOff = await p.locator(".roleGuide .dealThumb[data-lazy='off']").count();
  check(lazyOff > 0, "some off-screen thumbs stay lazy on open");

  // Filter chips narrow cleanly.
  await p.locator(".roleChip", { hasText: "หมาป่า" }).click();
  check((await items.count()) === 4, "wolf team chip shows 4 roles");
  await p.locator(".roleChip", { hasText: "ทั้งหมด" }).click();
  check((await items.count()) === 28, "all chip restores 28 roles");

  // Search box filters & empty state recovers.
  const search = p.getByRole("searchbox", { name: "ค้นหาบทบาท" });
  await search.fill("แม่มด");
  check((await items.count()) === 2, "search แม่มด matches 2 roles");
  await search.fill("ไม่มีบทนี้แน่นอน");
  await p.getByText("ไม่พบบทบาทที่ตรงกับ", { exact: false }).waitFor();
  await click(p, "แสดงทั้งหมด");
  check((await items.count()) === 28, "reset recovers 28 roles");

  // Single-open accordion: opening the 2nd role closes the 1st.
  await items.nth(0).locator("summary").click();
  await items.nth(0).locator(".voiceButton").waitFor();
  await items.nth(1).locator("summary").click();
  await items.nth(1).locator(".voiceButton").waitFor();
  check((await p.locator("details.roleGuide[open]").count()) === 1, "only one role open at a time");

  // Full holographic card preview opens from the guide and closes cleanly.
  await items.nth(1).locator(".cardPreviewButton").click();
  const preview = p.locator(".rulesModal .guidePreview");
  await preview.waitFor({ state: "visible" });
  await preview.locator(".tarot").waitFor();
  check((await p.locator("dialog[open]").count()) === 1, "preview stays in the guide dialog");
  await p.waitForTimeout(350);
  await shot(p, "guide-preview");
  await preview.getByRole("button", { name: "ปิดการ์ด", exact: true }).click();
  await preview.waitFor({ state: "detached" });
  await items.nth(1).locator(".cardPreviewButton:focus").waitFor();
  await p.keyboard.press("Enter");
  await preview.waitFor();
  await p.keyboard.press("Escape");
  await preview.waitFor({ state: "detached" });
  await items.nth(1).locator(".cardPreviewButton:focus").waitFor();

  // Every role plays its own bundled MP3 clip, one at a time, and all 28 return 200 audio/mpeg.
  for (let i = 0; i < 28; i++) {
    await items.nth(i).locator("summary").click();
    await items.nth(i).locator(".voiceButton").click();
  }
  const played = await p.evaluate(() => window.played);
  check(
    new Set(played).size === 28 && played.every((s) => /^\.\/assets\/voices\/[a-z]+\.mp3$/.test(s)),
    "28 different bundled MP3 clips",
  );
  for (const src of played) {
    const res = await p.request.get(new URL(src, p.url()).href);
    check(res.status() === 200 && /audio\/mpeg|audio\/mp3/.test(res.headers()["content-type"] || ""), `bad asset ${src}: ${res.status()}`);
  }
  await p.waitForTimeout(50);
  check((await p.getByRole("button", { name: /^หยุดเสียง/ }).count()) === 1, "one voice at a time");
  await p.evaluate(() => window.finishLatestAudio());
  await p.getByRole("button", { name: /^หยุดเสียง/ }).waitFor({ state: "detached" });
  check(!(await p.locator(".voiceProblem").allTextContents()).join(""), "stopping a voice is not a problem");
  await items.nth(1).scrollIntoViewIfNeeded();
  await shot(p, "guide-list");
  await click(p, "เข้าใจแล้ว");

  const broken = await open(390, 844, true);
  await click(broken, "วิธีเล่น");
  await broken.getByRole("button", { name: /^บทบาท/ }).click();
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
  await click(gm, "ข้ามไปพูดคุย");
  await p.locator(".room.day").waitFor();
  await p.locator("dialog.roleTour").waitFor({ state: "detached" });
  await p.getByRole("button", { name: "ดูการ์ดของฉัน" }).click();
  await p.locator(".roleDialog .voiceButton").waitFor();
  await shot(p, "guide-review");
  await click(p, "ปิดการ์ด");
  check(!errors.length, errors.join());
  console.log("PASS lazy catalog, search, chips, lazy thumbs (" + lazyOff + " deferred), single-open, bundled voices, error state, own card");
} finally {
  await browser.close();
}
