import { playNightPage } from "./night.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = process.env.ORIGIN || "http://127.0.0.1:3447";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl", "--mute-audio"] });
const errors = [];
try {
  const open = async (width = 1360) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const p = await context.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(origin);
    await p.locator("b.on").waitFor();
    return p;
  };
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const gm = await open();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("Host");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent()).trim().split(" ")[1];
  const rules = gm.getByRole("combobox", { name: "กติกา", exact: true });
  assert.equal(await rules.innerText(), "Original + Online");
  assert.equal(await gm.locator("select").count(), 0);
  // Keyboard: open, move, choose, and Escape leaves the value alone.
  await rules.press("ArrowDown");
  await rules.press("ArrowDown");
  await rules.press("Enter");
  await rules.getByText("แบบเดิม").waitFor();
  await rules.press("Enter");
  await rules.press("ArrowUp");
  await rules.press("Escape");
  await gm.getByRole("listbox").waitFor({ state: "hidden" });
  assert.equal(await rules.innerText(), "แบบเดิม");
  // Mouse: a second click on the button closes the list again.
  await rules.click();
  await gm.getByRole("listbox").waitFor();
  await rules.click();
  await gm.getByRole("listbox").waitFor({ state: "hidden" });
  await rules.click();
  await gm.getByRole("option", { name: "Original + Online" }).click();
  await rules.getByText("Original + Online").waitFor();
  await gm.getByRole("combobox", { name: "ชุดบทบาท" }).click();
  await gm.getByRole("option", { name: "มนตร์ดำ" }).hover();
  await gm.screenshot({ path: "/tmp/dropdown.png" });
  await gm.setViewportSize({ width: 390, height: 844 });
  await gm.keyboard.press("Escape");
  const deck = gm.getByRole("combobox", { name: "ชุดบทบาท" });
  await deck.click();
  // The list survives a scroll and stays next to its button.
  await gm.evaluate(() => scrollBy(0, 60));
  await gm.waitForTimeout(200);
  const [box, menu] = [await deck.boundingBox(), await gm.getByRole("listbox").boundingBox()];
  assert.ok(Math.min(Math.abs(menu.y - box.y - box.height), Math.abs(box.y - menu.y - menu.height)) < 10);
  await gm.screenshot({ path: "/tmp/dropdown-mobile.png" });
  await gm.keyboard.press("Escape");
  await gm.setViewportSize({ width: 1360, height: 900 });
  await click(gm, "4 ที่นั่ง");
  await gm.locator(".teamEditor summary").click();
  for (const name of ["ลด ผู้หยั่งรู้", "ลด บอดี้การ์ด", "เพิ่ม แม่มด", "เพิ่ม นายพราน"]) await click(gm, name);
  await gm.screenshot({ path: "/tmp/original-lobby.png", fullPage: true });
  const names = ["Ann", "Bob", "Cat", "Dan"];
  const players = await Promise.all(names.map(async (name) => {
    const p = await open(390);
    await click(p, "เข้าร่วมห้อง");
    await p.locator("input").first().fill(name);
    await p.locator("input").last().fill(code);
    await click(p, "เข้าห้อง");
    await click(p, "พร้อมเล่น");
    return p;
  }));
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  const labels = ["หมาป่า", "แม่มด", "นายพราน", "ชาวบ้าน"];
  const by = {};
  for (const [i, p] of players.entries()) {
    await p.getByRole("button", { name: "แตะเพื่อพลิกการ์ด" }).click();
    const role = await p.locator(".tarotText h2").textContent();
    by[role] = { p, name: names[i] };
  }
  assert.deepEqual(Object.keys(by).sort(), labels.sort());
  assert.match(await by["แม่มด"].p.locator(".tarotText").innerText(), /ตื่นหลังทุกคน/);
  await click(gm, "เริ่มช่วงกลางวัน");
  const step = async (name) => {
    // The result card covers the board until it is dismissed.
    await gm.waitForFunction(() => !document.querySelector(".verdictDialog[open]"), null, { timeout: 20000 });
    await click(gm, name);
    await click(gm, "ยืนยัน");
  };
  await step("เปิดโหวต");
  await step("เปิดผลโหวต");
  const seat = (p, name) => p.locator(".seat.target").filter({ hasText: name }).locator("button").first();
  const clear = async (p) => {
    await p.locator("dialog.verdictDialog[open] .verdictBack").click();
    await p.locator("dialog.verdictDialog[open] .verdictClose").click();
  };
  const wolf = by["หมาป่า"], witch = by["แม่มด"], hunter = by["นายพราน"];
  await clear(wolf.p);
  await witch.p.getByText("GM กำลังปลุกหมาป่า").waitFor();
  await gm.locator(".nightCall h2", { hasText: "ปลุกหมาป่า" }).waitFor();
  await gm.screenshot({ path: "/tmp/night-call-gm.png" });
  // On a phone the wake button is on screen without scrolling.
  const size = gm.viewportSize();
  await gm.setViewportSize({ width: 390, height: 844 });
  await gm.waitForTimeout(400);
  const wakeButton = await gm.locator(".panel > .gold").boundingBox();
  assert.ok(wakeButton.y > 700 && wakeButton.y + wakeButton.height <= 844, JSON.stringify(wakeButton));
  await gm.screenshot({ path: "/tmp/night-call-phone.png" });
  await gm.setViewportSize(size);
  await witch.p.screenshot({ path: "/tmp/night-asleep.png" });
  await seat(wolf.p, hunter.name).click();
  await click(wolf.p, "ยืนยัน");
  await gm.locator(".seat", { hasText: wolf.name }).getByText("→ " + hunter.name).waitFor();
  await step("ปลุกแม่มด");
  await clear(witch.p);
  await witch.p.getByText("แม่มด เลือกใช้ยา").waitFor();
  const save = witch.p.getByRole("button", { name: "ใช้ยาช่วย " + hunter.name });
  await save.waitFor();
  assert.equal(await wolf.p.getByText("ใช้ยาช่วย").count(), 0);
  // The potion can be taken back until the turn ends.
  await save.click();
  await click(witch.p, "ยกเลิกการช่วย " + hunter.name);
  await save.waitFor();
  await click(witch.p, "เก็บยาพิษไว้");
  await witch.p.screenshot({ path: "/tmp/original-witch-confirm.png" });
  await click(witch.p, "ยืนยัน");
  await witch.p.screenshot({ path: "/tmp/original-witch.png" });
  await step("ประกาศผล");
  await step("เริ่มพูดคุย");
  await clear(hunter.p);
  await hunter.p.getByText("คุณตายแล้ว เลือกคนที่จะยิง").waitFor();
  await hunter.p.screenshot({ path: "/tmp/original-hunter.png" });
  await gm.screenshot({ path: "/tmp/original-hunt-gm.png" });
  await seat(hunter.p, wolf.name).click();
  await click(hunter.p, "ยืนยัน");
  await click(hunter.p, "ยืนยันการยิง");
  await gm.locator(".room.end").waitFor();
  await gm.getByText("ชาวบ้านชนะ").first().waitFor({ state: "attached" });
  await by["ชาวบ้าน"].p.locator("dialog.verdictDialog[open]").getByText("นัดสุดท้ายของนายพราน").waitFor();
  await by["ชาวบ้าน"].p.locator("dialog.verdictDialog[open] .verdictBack").click();
  await by["ชาวบ้าน"].p.screenshot({ path: "/tmp/original-shot.png" });
  assert.deepEqual(errors, []);
  console.log("PASS lobby rules, witch's turn and hunter's shot in the browser");
} finally {
  await browser.close();
}
