// After the deal the GM wakes the roles one by one: only their players see the card, and the pack meets.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl", "--mute-audio"] });
try {
  const open = async (viewport) => {
    const p = await browser.newPage({ viewport });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(process.env.ORIGIN || "http://127.0.0.1:3210");
    await p.locator("b.on").waitFor();
    return p;
  };
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const gm = await open({ width: 1360, height: 800 });
  const p = await open({ width: 390, height: 844 });
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent()).trim().split(" ")[1];
  await click(p, "เข้าร่วมห้อง");
  await p.locator("input").first().fill("Guest");
  await p.locator("input").last().fill(code);
  await click(p, "เข้าห้อง");
  await click(p, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  // The deal plays for about nine seconds before this unlocks.
  await gm.getByRole("button", { name: "ปลุกทีละบท", exact: true }).click({ timeout: 30000 });
  await p.locator("#tourTitle", { hasText: "ทุกคนหลับตาลง" }).waitFor();
  await gm.locator(".tourScript", { hasText: "ยินดีต้อนรับ" }).waitFor();
  const seen = [], awake = [];
  for (;;) {
    const before = await gm.locator(".tourScript").innerText();
    await click(gm, "ถัดไป");
    await gm.waitForFunction((old) => document.querySelector(".tourScript").innerText !== old, before);
    const title = await gm.locator("#tourTitle").textContent();
    const text = await gm.locator("dialog.roleTour").innerText();
    assert.ok(!/Guest|BOT/.test(text), "a player's name is on the GM's screen");
    if (title === "ทุกคนลืมตาขึ้น") break;
    const name = title.replace("ลืมตาขึ้น", "");
    seen.push(name);
    // The guest is either the one called, with a card, or asleep, with none.
    await p.waitForFunction(
      (name) => ["#tourTitle", ".tourHead small"].some((q) => document.querySelector(q).textContent.includes(name)), name);
    assert.equal(await p.locator(".tourScript").count(), 0);
    const mine = (await p.locator("#tourTitle").textContent()) !== "หลับตา";
    assert.equal(await p.locator(".tourCard").count(), mine ? 1 : 0, "a card only for the role called");
    if (mine) awake.push(name);
    if (mine) await p.waitForTimeout(400).then(() => p.screenshot({ path: "/tmp/tour-awake.png" }));
    else await p.screenshot({ path: "/tmp/tour-asleep.png" });
    if (seen.length === 1) {
      await gm.waitForTimeout(400);
      await gm.screenshot({ path: "/tmp/tour-gm.png" });
      await gm.setViewportSize({ width: 390, height: 844 });
      await gm.waitForTimeout(300);
      await gm.screenshot({ path: "/tmp/tour-gm-phone.png" });
      await gm.setViewportSize({ width: 1360, height: 800 });
      // A player may put the page away and come back to it, and a reload lands on the same step.
      await click(p, "ซ่อนหน้านี้");
      await click(p, "กลับไปฟัง GM");
      await gm.reload();
      await gm.locator("#tourTitle", { hasText: title }).waitFor();
    }
  }
  assert.deepEqual(seen, ["หมาป่า", "ผู้หยั่งรู้", "บอดี้การ์ด", "ชาวบ้าน"]);
  assert.equal(awake.length, 1, "each player is called once");
  await click(gm, "เริ่มพูดคุย");
  await p.locator("dialog.roleTour").waitFor({ state: "detached" });
  await p.locator(".clock", { hasText: /^(3:00|2:5\d)$/ }).waitFor();
  await packMeets();
  console.log("PASS each role opens its eyes alone, the pack meets when called, and the clock starts afresh");
} finally {
  await browser.close();
}

/** Six players over the socket: the wolves learn of each other at their own call, not before. */
async function packMeets() {
  const origin = process.env.ORIGIN || "http://127.0.0.1:3210";
  const wait = async (check, what) => {
    for (let i = 0; i < 1200; i++) {
      if (check()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("timeout: " + what);
  };
  const open = async (message) => {
    const c = { send: (type, fields = {}) => c.ws.send(JSON.stringify({ type, rev: c.s.rev, ...fields })) };
    c.ws = new WebSocket(origin.replace("http", "ws") + "/ws", { headers: { Origin: origin } });
    c.ws.onopen = () => c.ws.send(JSON.stringify(message));
    c.ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.type === "state") c.s = m; };
    await wait(() => c.s, "join");
    return c;
  };
  const gm = await open({ type: "create", name: "GM" });
  const players = [];
  for (let i = 0; i < 6; i++) players.push(await open({ type: "join", code: gm.s.code, name: "P" + i }));
  gm.send("size", { value: 6 });
  await wait(() => gm.s.size === 6, "six seats");
  for (const c of players) c.send("ready");
  await wait(() => gm.s.people.slice(1).every((x) => x.ready), "ready");
  gm.send("start");
  await wait(() => gm.s.phase === "intro", "intro");
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal", "deal");
  await new Promise((r) => setTimeout(r, 9200));
  gm.send("finishDeal", { value: 0 });
  await wait(() => players.every((c) => c.s.tour === 0), "the introduction starts");
  const known = (c) => c.s.people.filter((x) => x.role && x.id !== c.s.id).length;
  const wolves = players.filter((c) => gm.s.people.find((x) => x.id === c.s.id).role === "wolf");
  assert.equal(wolves.length, 2);
  assert.ok(players.every((c) => known(c) === 0), "nobody knows anyone yet");
  gm.send("tour", { value: 1 });
  await wait(() => players.every((c) => c.s.tour === 1), "wolves called");
  for (const c of players) assert.equal(known(c), wolves.includes(c) ? 1 : 0);
  for (const c of [gm, ...players]) c.ws.close();
}
