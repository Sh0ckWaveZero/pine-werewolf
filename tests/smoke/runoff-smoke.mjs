// A tied vote opens one more ballot: the page offers only the tied seats, then exiles the winner.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = process.env.ORIGIN || "http://127.0.0.1:3210";
const shots = process.env.SHOTS;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl", "--mute-audio"],
});
const sockets = [];
async function wait(check) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (check()) return;
    await Bun.sleep(10);
  }
  throw Error("timeout: " + check);
}
async function join(code, name) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: origin },
  });
  sockets.push(ws);
  const client = {
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, rev: this.s?.rev, ...fields }));
    },
  };
  ws.onopen = () => ws.send(JSON.stringify({ type: "join", name, code }));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") client.s = m;
  };
  await wait(() => client.s);
  client.send("ready");
  return client;
}
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).click();
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  const p = await context.newPage();
  p.setDefaultTimeout(14000);
  await p.goto(origin);
  await p.locator("b.on").waitFor();
  return p;
}
try {
  const gm = await open(1360);
  const me = await open(390);
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await click(me, "เข้าร่วมห้อง");
  await me.locator("input").first().fill("Me");
  await me.locator("input").last().fill(code);
  await click(me, "เข้าห้อง");
  await click(me, "พร้อมเล่น");
  const players = [];
  for (let i = 1; i <= 7; i++) players.push(await join(code, "Seat " + i));
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await click(gm, "เริ่มช่วงกลางวัน");
  await me.locator(".room.day").waitFor();
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await me.locator(".room.vote").waitFor();
  await wait(() => players.every((p) => p.s.phase === "vote"));

  const [first, second] = players.map((p) => p.s.id);
  players[2].send("choose", { target: first });
  players[3].send("choose", { target: second });
  await gm.getByText("โหวตแล้ว 2/8", { exact: true }).waitFor();
  assert.equal(await me.locator(".seat.target").count(), 7);
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");

  await me.locator(".phaseGuide", { hasText: "คะแนนเสมอ · โหวตใหม่อีกรอบ" }).waitFor();
  await gm.locator(".phaseGuide", { hasText: "Seat 1, Seat 2" }).waitFor();
  assert.equal(await me.locator(".seat.target").count(), 2);
  assert.equal(await me.locator(".seat.notTied").count(), 6);
  assert.equal(await me.locator("dialog.verdictDialog[open]").count(), 0);
  if (shots) {
    await me.screenshot({ path: `${shots}/runoff-player.png` });
    await gm.screenshot({ path: `${shots}/runoff-gm.png` });
  }
  await me.locator(".seat.target > button", { hasText: "Seat 1" }).click();
  await click(me, "ยืนยัน");
  // The original rules need more than half of all eight seats, not of the ballots cast.
  await wait(() => players.every((p) => p.s.runoff));
  for (const p of players.slice(1, 5)) p.send("choose", { target: first });
  await gm.getByText("โหวตแล้ว 5/8", { exact: true }).waitFor();
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await gm.locator(".room.night, .room.end").waitFor();
  // The exiled seat keeps its role secret, except between two wolves.
  await me.locator("dialog.verdictDialog[open] .verdictBack").click();
  await me.locator("dialog.verdictDialog[open] h3", { hasText: "Seat 1" }).waitFor();
  assert.equal(await me.locator(".verdictRole").count(), 0);
  if (shots) await me.screenshot({ path: `${shots}/exile-card.png` });
  await me.locator("dialog.verdictDialog[open] .verdictClose").click();
  const pack = (await me.locator(".self .seatRole.wolf").count()) > 0;
  const fallen = me.locator(".seat.dead .seatRole");
  await fallen.waitFor({ state: "attached" });
  if (!pack) assert.match(await fallen.getAttribute("class"), /\bhidden\b/);
  if (shots) await me.screenshot({ path: `${shots}/exile-seat.png` });
  const history = await gm.locator(".historyBody").first().innerText();
  assert.match(history, /เสมอ: Seat 1, Seat 2 — โหวตใหม่/);
  assert.match(history, /Seat 1 ถูกขับออก/);
  if (shots) await gm.locator("section.history").screenshot({ path: `${shots}/runoff-history.png` });
  console.log("PASS a tie opens one ballot between the tied seats, and its winner is exiled");
} finally {
  for (const ws of sockets) ws.close();
  await browser.close();
}
