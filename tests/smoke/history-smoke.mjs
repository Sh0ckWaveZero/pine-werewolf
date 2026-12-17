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

  // Night 1 only introduces the wolves to each other: nobody may act, so the GM
  // moves the game on. The game opens with a day, so this is still round 1.
  await wait(() => gm.s.quietNight === true);
  for (const p of [gm, ...players]) assert.equal(p.s.targets.length, 0);
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"));
  assert.deepEqual(gm.s.history, [
    opening,
    { round: 1, night: { wolves: [], quiet: true } },
  ]);
  assert.equal(gm.s.people.filter((a) => a.dead).length, 1);

  // Round 1 vote: four split ballots leave the leader short of half, so nobody is
  // exiled although there is a clear front-runner.
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "day"));
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "vote"));
  // The GM is people[0] and never dies, so the living players start at index 1.
  const living = gm.s.people.slice(1).filter((a) => !a.dead);
  const [lead, second, third] = living;
  const ballotCasters = living.slice(3);
  const ballot = new Map([
    [ballotCasters[0].id, lead.id],
    [ballotCasters[1].id, lead.id],
    [ballotCasters[2].id, second.id],
    [ballotCasters[3].id, third.id],
  ]);
  const byId = (id) => players.find((p) => p.s.id === id);
  for (const [voter, target] of ballot) byId(voter).send("choose", { target });
  for (const candidate of [lead, second, third])
    byId(candidate.id).send("choose", { target: "abstain" });
  await wait(() => gm.s.people.filter((a) => a.choice).length === 7);
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "night"));
  const round1 = {
    round: 1,
    night: { wolves: [], quiet: true },
    vote: {
      votes: [
        { name: ballotCasters[0].name, target: lead.name },
        { name: ballotCasters[1].name, target: lead.name },
        { name: ballotCasters[2].name, target: second.name },
        { name: ballotCasters[3].name, target: third.name },
      ],
      abstained: [lead.name, second.name, third.name],
      skipped: [],
      noMajority: true,
    },
  };
  assert.deepEqual(gm.s.history, [opening, round1]);
  assert.equal(gm.s.round, 2);

  // Night 2 is the first night with actions. The night ends by itself once every
  // acting player has chosen and locked in.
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
  // Only the opening vote could have removed the doctor or the seer, and the
  // server then records no entry for that role.
  const alive = (roleName) =>
    gm.s.people.find((a) => a.role === roleName && !a.dead);
  const doctor = alive("doctor");
  const seer = alive("seer");
  assert.deepEqual(gm.s.history, [
    opening,
    round1,
    {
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
    },
  ]);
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
  await click(gmPage, "เปิดผลโหวต");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.night");
  await click(gmPage, "ประกาศผล");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.dawn");
  await card(1).waitFor();
  assert.ok((await card(0).getAttribute("class")).includes("open"));
  assert.ok((await card(0).locator(".historyHead").textContent()).includes("รอบ 1"));
  // Night 1 only introduces the wolves, so the round 1 card lists no choices.
  const quietBody = await card(0).locator(".historyBody").textContent();
  assert.ok(quietBody.includes("คืนแนะนำตัว"));
  assert.ok(!quietBody.includes("ไม่ได้เลือก"));
  const secondHead = await card(1).locator(".historyHead").textContent();
  assert.ok(secondHead.includes("กลางวันแรก"));
  assert.ok(!secondHead.includes("กำลังเล่น"));
  // Bot votes are random, so only check that the opening card names an outcome.
  await card(1).locator(".historyHead").click();
  const outcome = await card(1).locator(".historyOutcome").textContent();
  await card(1).locator(".historyHead").click();
  assert.match(outcome, /ถูกขับออก|เสมอ|ไม่ถึงครึ่ง|คะแนน/);

  // Night 2 is the first with actions. Bots may finish it by themselves before
  // the human player acts, so only press the night button while it is still night.
  await click(gmPage, "เริ่มพูดคุย");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.day");
  await click(gmPage, "เปิดโหวต");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.vote");
  await click(gmPage, "เปิดผลโหวต");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.night, .room.dawn");
  if (await playerPage.locator(".room.night").count()) {
    await click(gmPage, "ประกาศผล");
    await click(gmPage, "ยืนยัน");
  }
  await playerPage.waitForSelector(".room.dawn");
  await card(2).waitFor();
  assert.ok((await card(0).locator(".historyHead").textContent()).includes("รอบ 2"));
  assert.ok((await card(0).getAttribute("class")).includes("open"));
  const nightBody = await card(0).locator(".historyBody").textContent();
  assert.ok(nightBody.includes("หมาป่า ·"));
  assert.ok(nightBody.includes("ผลเช้า"));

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
