import { chromium } from "playwright-core";
import assert from "node:assert/strict";
// The seat ring, the GM's seat picker and the connection notices, in a real browser.
// Two rooms in all, because a server lets one address open five rooms a minute.
const origin = process.env.ORIGIN || "http://127.0.0.1:3210";
const shots = process.env.SHOTS;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl"],
});
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function host(seats) {
  const gm = await browser.newPage({ viewport: { width: 1360, height: 800 } });
  gm.setDefaultTimeout(12000);
  gm.on("pageerror", (e) => console.error(e.message));
  await gm.goto(origin);
  await gm.locator("b.on").waitFor();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("Host");
  await click(gm, "สร้างห้องเป็น Game Master");
  if (seats !== 8) await click(gm, `${seats} ที่นั่ง`);
  await gm.getByText(`0/${seats} คน`, { exact: true }).waitFor();
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  return { gm, code };
}
/** Every seat sits inside the ring, overlaps no other, and is large enough to tap. */
async function checkRing(page, seats, label) {
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll(".seat").length === n &&
      !document.querySelector(".seat .empty"),
    seats,
  );
  assert.equal(await page.locator(".seat .empty").count(), 0, label);
  const ring = await page.locator(".circle").boundingBox();
  const boxes = await page.locator(".seat").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    }),
  );
  assert.equal(boxes.length, seats, label);
  for (const [i, a] of boxes.entries()) {
    assert.ok(
      a.x >= ring.x - 1 &&
        a.y >= ring.y - 1 &&
        a.x + a.w <= ring.x + ring.width + 1 &&
        a.y + a.h <= ring.y + ring.height + 1,
      `${label}: seat ${i} stays inside the ring`,
    );
    assert.ok(
      a.w >= 44 && a.h >= 44,
      `${label}: seat ${i} is big enough to tap`,
    );
    for (const [j, b] of boxes.entries())
      if (j > i)
        assert.ok(
          a.x + a.w <= b.x + 1 ||
            b.x + b.w <= a.x + 1 ||
            a.y + a.h <= b.y + 1 ||
            b.y + b.h <= a.y + 1,
          `${label}: seats ${i} and ${j} overlap`,
        );
  }
}
async function leave(gm) {
  await click(gm, "ออกจากห้อง");
  await click(gm, "ยืนยัน");
  await gm.locator("main.home").waitFor();
}
try {
  // One lobby resized four times: the ring follows the seat picker.
  let { gm, code } = await host(6);
  for (const seats of [6, 9, 11, 12]) {
    await click(gm, `${seats} ที่นั่ง`);
    await gm
      .getByRole("button", { name: `${seats} ที่นั่ง`, pressed: true })
      .waitFor();
    await click(gm, `เติมบอตให้ครบ ${seats} คน`);
    await gm.getByText(`${seats}/${seats} คน`, { exact: true }).waitFor();
    await checkRing(gm, seats, `${seats} seats on a desktop`);
    if (shots) await gm.screenshot({ path: `${shots}/seats-${seats}.png` });
  }
  await leave(gm);

  // The same twelve seats on a phone, where the twelfth player sits.
  ({ gm, code } = await host(12));
  await click(gm, "เติมบอตให้ครบ 12 คน");
  await gm.getByText("12/12 คน", { exact: true }).waitFor();
  await gm.getByRole("button", { name: "นำ BOT 12 ออก", exact: true }).click();
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  phone.setDefaultTimeout(20000);
  phone.on("pageerror", (e) => console.error(e.message));
  // Keep a handle on the page's sockets so the test can drop them; while `__offline`
  // is set, every new socket is pointed at a closed port, as a dead network would.
  await phone.addInitScript(() => {
    const Real = window.WebSocket;
    window.__sockets = [];
    window.__offline = false;
    window.WebSocket = class extends Real {
      constructor(url, protocols) {
        super(window.__offline ? "ws://127.0.0.1:1/" : url, protocols);
        window.__sockets.push(this);
      }
    };
  });
  await phone.goto(origin + "/?room=" + code);
  await phone.locator("input").first().fill("Guest");
  await click(phone, "เข้าห้อง");
  await checkRing(phone, 12, "12 seats on a phone");
  if (shots) await phone.screenshot({ path: `${shots}/seats-12-phone.png` });

  // Dropping off is told to the table, and the dropped player sees that they are offline.
  await phone.evaluate(() => {
    window.__offline = true;
    window.__sockets.splice(0).forEach((socket) => socket.close());
  });
  await phone.getByText("ขาดการเชื่อมต่อ กำลังเชื่อมใหม่…").waitFor();
  await gm.getByText("Guest หลุดการเชื่อมต่อ", { exact: true }).waitFor();
  if (shots) await gm.screenshot({ path: `${shots}/player-offline.png` });
  await phone.evaluate(() => {
    window.__offline = false;
  });
  await gm.getByText("Guest กลับมาแล้ว", { exact: true }).waitFor();
  await phone
    .getByText("ขาดการเชื่อมต่อ กำลังเชื่อมใหม่…")
    .waitFor({ state: "hidden" });
  if (shots) await phone.screenshot({ path: `${shots}/player-back.png` });

  // Into the game: the intro counts the wolves of a twelve-seat table.
  await click(phone, "พร้อมเล่น");
  await click(gm, "เริ่มเกม");
  await gm.getByText("แต่สามคนในวงนี้… เป็นหมาป่า").waitFor();
  await gm.locator("section.deal").waitFor();
  await gm.waitForTimeout(9300);
  await click(gm, "เริ่มช่วงกลางวัน");
  await gm.locator(".room.day").waitFor();
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  // The bots vote at once; the count says how many ballots are in, never for whom.
  await gm.getByText("โหวตแล้ว 11/12", { exact: true }).waitFor();
  await phone.locator(".seat:not(.self) > button").first().click();
  await click(phone, "ยืนยัน");
  await gm.getByText("โหวตแล้ว 12/12", { exact: true }).waitFor();
  if (shots) await phone.screenshot({ path: `${shots}/vote-progress-phone.png` });
  console.log(
    "PASS: seat rings of 6, 9, 11 and 12 on a desktop and 12 on a phone, drop and return notices, the wolf count in the intro, vote progress",
  );
} finally {
  await browser.close();
}
