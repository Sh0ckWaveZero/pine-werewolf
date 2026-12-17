import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = (process.env.ORIGIN || "http://127.0.0.1:3210").replace(
  /\/$/,
  "",
);
const base = new URL(origin + "/");
const clients = [];
let browser;
async function open(msg) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: base.origin },
  });
  const client = {
    ws,
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, rev: this.s?.rev, ...fields }));
    },
  };
  clients.push(client);
  ws.onopen = () => ws.send(JSON.stringify(msg));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") client.s = m;
    if (m.type === "error") client.error = m.error;
  };
  await wait(() => client.s || client.error);
  return client;
}
async function wait(check, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (check()) return;
    await Bun.sleep(10);
  }
  throw Error(`timeout after ${timeoutMs}ms: ${check}`);
}
try {
  // Part A — the GM alone receives the per-round log over WebSocket.
  const gm = await open({ type: "create", name: "host" });
  const code = gm.s.code;
  const players = [];
  for (let i = 1; i <= 8; i++) {
    const p = await open({ type: "join", name: "p" + i, code });
    players.push(p);
    p.send("ready");
  }
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  gm.send("start");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "intro"));
  gm.send("skipIntro");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "deal"));
  await Bun.sleep(9100);
  for (const p of players) p.send("flip");
  await wait(() => gm.s.people.filter((a) => a.opened).length === 8);
  for (const p of players) {
    await wait(() => p.s.people.some((a) => a.id === p.s.id && a.role));
    p.send("ack");
  }
  await wait(() => [gm, ...players].every((p) => p.s.phase === "day"));
  assert.deepEqual(gm.s.history, [{ round: 1, opening: true }]);
  for (const p of players) assert.equal(p.s.history, undefined);

  // Opening vote: everyone votes p1 out while p1 abstains.
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "vote"));
  const people = new Map(gm.s.people.map((a) => [a.id, a]));
  const p1 = players.find((p) => people.get(p.s.id)?.name === "p1");
  const nameOfPlayer = (p) => people.get(p.s.id).name;
  const p1Id = [...people.values()].find((a) => a.name === "p1").id;
  for (const p of players) if (p !== p1) p.send("choose", { target: p1Id });
  p1.send("choose", { target: "abstain" });
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "night"));
  const opening = {
    round: 1,
    opening: true,
    vote: {
      votes: players
        .filter((p) => p !== p1)
        .map((p) => ({ name: people.get(p.s.id).name, target: "p1" })),
      abstained: ["p1"],
      skipped: [],
      exiled: { name: "p1", role: people.get(p1Id).role },
    },
  };
  assert.deepEqual(gm.s.history, [opening]);
  for (const p of players) assert.equal(p.s.history, undefined);

  // Night 1 is a quiet introduction night: nobody acts and nobody dies. Skip it,
  // then the day and its vote (no ballots, so nobody is exiled) to reach night 2.
  assert.equal(gm.s.quietNight, true);
  for (const p of players) assert.equal(p.s.targets.length, 0);
  for (const phase of ["dawn", "day", "vote", "night"]) {
    gm.send("next");
    await wait(() => [gm, ...players].every((p) => p.s.phase === phase));
  }
  assert.equal(gm.s.quietNight, false);
  assert.deepEqual(gm.s.history[1], {
    round: 1,
    night: { wolves: [], quiet: true },
    vote: {
      votes: [],
      abstained: [],
      skipped: players.filter((p) => p !== p1).map((p) => nameOfPlayer(p)),
    },
  });

  // Night 2 is the first acting night. It ends by itself once every acting
  // player has chosen and locked in.
  const actors = players.filter((p) => p.s.targets.length);
  const victimId = gm.s.people.find((a) => a.role === "villager" && !a.dead).id;
  const chosen = new Map();
  for (const p of actors) {
    const wolf = p.s.people.some((a) => a.id === p.s.id && a.role === "wolf");
    const target = wolf ? victimId : p.s.targets.find((id) => id !== victimId);
    chosen.set(p.s.id, target);
    p.send("choose", { target });
  }
  await wait(
    () =>
      gm.s.people.filter((a) => chosen.has(a.id) && a.choice).length ===
      actors.length,
  );
  for (const p of actors) p.send("lock", { value: true });
  await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"), 6000);
  const nameOf = (id) => gm.s.people.find((a) => a.id === id)?.name;
  // The opening vote may already have exiled the doctor or the seer, and the
  // server then records no entry for that role that night.
  const alive = (roleName) =>
    gm.s.people.find((a) => a.role === roleName && !a.dead);
  const doctor = alive("doctor");
  const seer = alive("seer");
  const night2 = {
    round: 2,
    night: {
      wolves: gm.s.people
        .filter((a) => a.role === "wolf" && !a.dead)
        .map((a) => ({ name: a.name, target: nameOf(victimId) })),
      ...(doctor && {
        doctor: { name: doctor.name, target: nameOf(chosen.get(doctor.id)) },
      }),
      ...(seer && {
        seer: {
          name: seer.name,
          target: nameOf(chosen.get(seer.id)),
          wolf:
            gm.s.people.find((a) => a.id === chosen.get(seer.id)).role ===
            "wolf",
        },
      }),
      killed: { name: nameOf(victimId), role: "villager" },
    },
  };
  assert.deepEqual(gm.s.history[2], night2);
  assert.deepEqual(gm.s.history[0], opening);
  for (const p of players) assert.equal(p.s.history, undefined);
  assert.doesNotMatch(JSON.stringify(gm.s.history), /[0-9a-f]{8}-[0-9a-f]{4}-/i);
  console.log("PASS: GM history over WebSocket (names, privacy)");

  // Part B — the panel is rendered on the GM page only.
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--disable-webgl", "--mute-audio"],
  });
  const page = async (width, height) => {
    const p = await browser.newPage({ viewport: { width, height } });
    p.setDefaultTimeout(10000);
    p.on("pageerror", console.error);
    await p.goto(origin);
    await p.locator("b.on").waitFor();
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const click = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  const gmPage = await page(1360, 800);
  const playerPage = await page(390, 844);
  await click(gmPage, "สร้างห้อง");
  await gmPage.locator("input").fill("host");
  await click(gmPage, "สร้างห้องเป็น Game Master");
  const roomCode = (await gmPage.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await click(playerPage, "เข้าร่วมห้อง");
  await playerPage.locator("input").first().fill("player");
  await playerPage.locator("input").last().fill(roomCode);
  await click(playerPage, "เข้าห้อง");
  await click(playerPage, "พร้อมเล่น");
  await click(gmPage, "เติมบอตให้ครบ 8 คน");
  await click(gmPage, "เริ่มเกม");
  await playerPage.waitForSelector(".prologue");
  await click(gmPage, "ข้ามบทนำ");
  await gmPage
    .getByRole("button", { name: "เริ่มช่วงกลางวัน" })
    .click({ timeout: 24000 });
  await playerPage.waitForSelector(".room.day");
  await gmPage.locator("section.history").waitFor({ state: "visible" });
  const card = (n) => gmPage.locator(".historyRound").nth(n);
  const firstHead = await card(0).locator(".historyHead").textContent();
  assert.ok(firstHead.includes("กลางวันแรก"));
  assert.ok(firstHead.includes("กำลังเล่น"));
  assert.equal(await playerPage.locator(".history").count(), 0);
  await click(gmPage, "เปิดโหวต");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.vote");
  await click(gmPage, "สรุปคะแนน");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.night");
  await click(gmPage, "ประกาศผล");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.dawn");
  await card(1).waitFor();
  assert.ok((await card(0).getAttribute("class")).includes("open"));
  assert.ok(
    (await card(0).locator(".historyHead").textContent()).includes("รอบ 1"),
  );
  const nightBody = await card(0).locator(".historyBody").textContent();
  // Night 1 is the quiet introduction night, so the card shows one line for it.
  assert.ok(nightBody.includes("คืนแนะนำตัว"));
  const secondHead = await card(1).locator(".historyHead").textContent();
  assert.ok(secondHead.includes("กลางวันแรก"));
  assert.ok(!secondHead.includes("กำลังเล่น"));
  await card(1).locator(".historyHead").click();
  await card(1).locator(".historyHead").click();
  const firstHeadBtn = card(0).locator(".historyHead");
  await firstHeadBtn.click();
  assert.equal(await firstHeadBtn.getAttribute("aria-expanded"), "false");
  await card(0).locator(".historyBody").waitFor({ state: "detached" });
  await firstHeadBtn.click();
  assert.equal(await firstHeadBtn.getAttribute("aria-expanded"), "true");
  // The panel takes a fixed slice of the sidebar, so opening one more card must not make
  // the page taller, and the chat log keeps its own height. Both heights are read in one
  // step so a phase change cannot slip in between them.
  const pageHeights = await gmPage.evaluate(() => {
    const before = document.documentElement.scrollHeight;
    document.querySelectorAll(".historyHead")[1].click();
    return [before, document.documentElement.scrollHeight];
  });
  assert.equal(pageHeights[1], pageHeights[0]);
  const logHeight = await gmPage.evaluate(() =>
    Math.round(document.querySelector(".log").getBoundingClientRect().height),
  );
  assert.ok(logHeight >= 100, "chat log squeezed to " + logHeight + "px");
  console.log("PASS: GM history panel in the browser");
} finally {
  for (const c of clients) c.ws.close();
  await browser?.close();
}
