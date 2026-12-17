// The ornate card frame must never sit on top of a label, on any card or screen size.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const origin = process.env.ORIGIN || "http://127.0.0.1:3240";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl"] });
// Frame ink lives in the outer band, corner medallions and the four middle medallions (viewBox 300x450).
const SAFE = { left: 0.125, right: 0.875, top: 0.1, bottom: 0.9 };
async function textBoxesInside(page, selector) {
  return page.evaluate(
    ({ selector, SAFE }) => {
      const card = document.querySelector(selector);
      const box = card.getBoundingClientRect();
      const bad = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue;
        if (n.parentElement.closest(".aura")) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (!r.width) continue;
          const x0 = (r.left - box.left) / box.width,
            x1 = (r.right - box.left) / box.width,
            y0 = (r.top - box.top) / box.height,
            y1 = (r.bottom - box.top) / box.height;
          if (x0 < SAFE.left || x1 > SAFE.right || y0 < SAFE.top || y1 > SAFE.bottom)
            bad.push({ text: n.textContent.trim().slice(0, 30), x0, x1, y0, y1 });
        }
      }
      return bad;
    },
    { selector, SAFE },
  );
}
try {
  const gm = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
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
  await click(p, "แตะเพื่อพลิกการ์ด");
  await p.locator(".tarot").waitFor();
  const sizes = [[390, 844], [375, 667], [1360, 800]];
  for (const [w, h] of sizes) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(300);
    assert.deepEqual(await textBoxesInside(p, ".tarot"), [], `role card ${w}x${h}`);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await click(p, "รับทราบ");
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await p.locator(".room.vote").waitFor();
  await click(gm, "สรุปคะแนน");
  await click(gm, "ยืนยัน");
  const back = p.locator("dialog.verdictDialog[open] .verdictBack");
  await back.waitFor();
  await back.click();
  await p.locator("dialog.verdictDialog[open] .verdictCard").waitFor();
  for (const [w, h] of sizes) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(300);
    assert.deepEqual(await textBoxesInside(p, "dialog.verdictDialog[open] .verdictCard"), [], `verdict card ${w}x${h}`);
  }
  console.log("PASS card frames stay clear of every label");
} finally {
  await browser.close();
}
