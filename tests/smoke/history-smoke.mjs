import { playNightPage, playNight } from "./night.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { closeRunoff } from "./close-runoff.mjs";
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

  // Nobody acts on night 1, so the GM moves the game on. The game opens with a
  // day, so this is still round 1.
  const idle = (roleName) =>
    gm.s.people
      .filter((a) => a.role === roleName && !a.dead)
      .map((a) => ({ name: a.name }));
  const idleNight = {
    wolves: idle("wolf"),
    ...(idle("doctor").length && { doctor: idle("doctor")[0] }),
    ...(idle("seer").length && { seer: idle("seer")[0] }),
  };
  await playNight(gm, wait);
  await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"));
  assert.deepEqual(gm.s.history, [
    opening,
    { round: 1, night: idleNight },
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
    night: idleNight,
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

  // Everyone acts on night 2, each when the GM wakes their role.
  const victimId = gm.s.people.find((a) => a.role === "villager" && !a.dead).id;
  const chosen = new Map();
  await playNight(gm, wait, {
    act: async (call) => {
      await wait(() => players.every((p) => p.s.rev === gm.s.rev));
      const actors = players.filter((p) => p.s.targets.length);
      for (const p of actors) {
        const target = call === "wolf" ? victimId : p.s.targets.find((id) => id !== victimId);
        chosen.set(p.s.id, target);
        p.send("choose", { target });
      }
      await wait(() => actors.every((p) => gm.s.people.find((a) => a.id === p.s.id).choice));
      for (const p of actors) p.send("lock", { value: true });
      await wait(() => gm.s.allLocked);
    },
  });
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

  // The log stays the GM's alone until the game ends, when everybody gets the reveal.
  // Only wolves still in the game can leave: a dead seat stays dead until the reset.
  const wolves = players.filter((p) =>
    gm.s.people.some((a) => a.id === p.s.id && a.role === "wolf" && !a.dead),
  );
  assert.ok(wolves.length === 1 || wolves.length === 2);
  const stayed = players.filter((p) => !wolves.includes(p));
  for (const wolf of wolves) wolf.send("leave");
  await wait(() => [gm, ...stayed].every((p) => p.s.phase === "end"));
  assert.equal(gm.s.winner, "villagers");
  for (const p of stayed) assert.deepEqual(p.s.history, gm.s.history);
  // The server closes a leaver's socket right after the forfeit: leavers never held
  // the log and were gone before the reveal went out, so their last state has none.
  await wait(() => wolves.every((w) => w.ws.readyState === WebSocket.CLOSED));
  for (const p of wolves) assert.equal(p.s.history, undefined);
  const wolfNames = wolves.map(
    (p) => gm.s.people.find((a) => a.id === p.s.id)?.name,
  );
  assert.deepEqual(
    [...gm.s.history.at(-1).left].sort(),
    wolfNames.sort(),
  );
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
  await closeRunoff(gmPage);
  await playerPage.waitForSelector(".room.night");
  await playNightPage(gmPage);
  await playerPage.waitForSelector(".room.dawn");
  await card(1).waitFor();
  assert.ok((await card(0).getAttribute("class")).includes("open"));
  assert.ok((await card(0).locator(".historyHead").textContent()).includes("รอบ 1"));
  // Bots act from night 1, so the round 1 card already lists the wolves.
  const firstNight = await card(0).locator(".historyBody").textContent();
  assert.ok(firstNight.includes("หมาป่า ·"));
  const secondHead = await card(1).locator(".historyHead").textContent();
  assert.ok(secondHead.includes("กลางวันแรก"));
  assert.ok(!secondHead.includes("กำลังเล่น"));
  // Bot votes are random, so only check that the opening card names an outcome.
  await card(1).locator(".historyHead").click();
  const outcomes = await card(1).locator(".historyOutcome").allTextContents();
  assert.ok(outcomes.length === 1 || outcomes.length === 2);
  if (outcomes.length === 2) assert.match(outcomes[0], /เสมอ.*โหวตใหม่/);
  const outcome = outcomes.at(-1);
  await card(1).locator(".historyHead").click();
  assert.match(outcome, /ถูกขับออก|เสมอ|ไม่ถึงครึ่ง|คะแนน/);

  // Two votes and two kills can already end the game here. Bots may finish night 2 before
  // the human player acts, so only press the night button while it is still night.
  await click(gmPage, "เริ่มพูดคุย");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.day");
  await click(gmPage, "เปิดโหวต");
  await click(gmPage, "ยืนยัน");
  await playerPage.waitForSelector(".room.vote");
  await click(gmPage, "เปิดผลโหวต");
  await click(gmPage, "ยืนยัน");
  await closeRunoff(gmPage);
  await playerPage.waitForSelector(".room.night, .room.dawn, .room.end");
  if (await playerPage.locator(".room.night").count()) {
    await playNightPage(gmPage);
  }
  await playerPage.waitForSelector(".room.dawn, .room.end");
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

  // Part C — a player opens the reveal in the browser once the game is over.
  const gm2 = await open({ type: "create", name: "host" });
  const code2 = gm2.s.code;
  const others = [];
  for (let i = 1; i <= 7; i++) {
    const p = await open({ type: "join", name: "q" + i, code: code2 });
    others.push(p);
    p.send("ready");
  }
  const viewer = await page(1360, 800);
  await click(viewer, "เข้าร่วมห้อง");
  await viewer.locator("input").first().fill("viewer");
  await viewer.locator("input").last().fill(code2);
  await click(viewer, "เข้าห้อง");
  await click(viewer, "พร้อมเล่น");
  await wait(() => gm2.s.people.slice(1).filter((a) => a.ready).length === 8);
  // Both games on this page run the same script, so it lives in two local helpers.
  const dealDay = async () => {
    gm2.send("start");
    await wait(() => gm2.s.phase === "intro");
    gm2.send("skipIntro");
    await wait(() => gm2.s.phase === "deal");
    // The deal ignores actions during its first nine seconds; the GM can then end it at once.
    await Bun.sleep(9100);
    gm2.send("finishDeal");
    await wait(() => gm2.s.phase === "day");
  };
  // Vote one wolf out in the opening vote and the other in the next one, whatever
  // seats they hold; the browser player never votes.
  const advance = async (phase) => {
    gm2.send("next");
    await wait(() => [gm2, ...others].every((p) => p.s.phase === phase));
  };
  const exile = async (wolfId, phaseAfter) => {
    const voters = others.filter((p) => p.s.targets.includes(wolfId));
    for (const p of voters) p.send("choose", { target: wolfId });
    await wait(
      () => gm2.s.people.filter((a) => a.choice === wolfId).length === voters.length,
    );
    gm2.send("next");
    await wait(() => [gm2, ...others].every((p) => p.s.phase === phaseAfter));
  };
  const voteWolvesOut = async () => {
    const wolfIds = gm2.s.people.filter((a) => a.role === "wolf").map((a) => a.id);
    await advance("vote");
    await exile(wolfIds[0], "night");
    await playNight(gm2, wait);
    await wait(() => [gm2, ...others].every((p) => p.s.phase === "dawn"));
    await advance("day");
    await advance("vote");
    await exile(wolfIds[1], "end");
  };
  await dealDay();
  await viewer.waitForSelector(".room.day");
  for (const p of others) assert.equal(p.s.history, undefined);
  const reveal = viewer.getByRole("button", { name: "ดูประวัติเกม" });
  assert.equal(await reveal.count(), 0);
  assert.equal(await viewer.locator(".history").count(), 0);
  await voteWolvesOut();
  for (const p of others) assert.deepEqual(p.s.history, gm2.s.history);
  await viewer.waitForSelector(".room.end");

  // The final verdict card opens by itself and flips on its own after 12 s; tapping the
  // back is faster, and if the timer wins the race the acknowledge button still follows.
  const verdictCard = viewer.locator("dialog.verdictDialog[open]");
  await verdictCard.waitFor({ timeout: 10000 });
  await verdictCard
    .getByRole("button", { name: /แตะเพื่อพลิกดูผล/ })
    .click({ timeout: 2000 })
    .catch(() => {});
  await verdictCard
    .getByRole("button", { name: "รับทราบ" })
    .click({ timeout: 15000 });
  await verdictCard.waitFor({ state: "detached" });

  await reveal.click();
  const dialog = viewer.locator("dialog.historyModal");
  await dialog.waitFor({ state: "visible" });
  // A long log opens at its first round: focus goes to the X at the top, not to the
  // button at the end of the content.
  assert.equal(
    await dialog.evaluate(
      (el) => document.activeElement === el.querySelector("button.close"),
    ),
    true,
  );
  assert.equal(
    await dialog.locator(".historyRound.open").count(),
    await dialog.locator(".historyRound").count(),
  );
  const text = await dialog.innerText();
  assert.ok(text.includes("หมาป่าไม่ได้เลือก"));
  assert.ok(text.includes("ถูกขับออก"));
  // A chat after the game must not close the reveal.
  others[0].send("chat", { text: "gg" });
  await viewer.locator(".log").getByText("gg").waitFor({ state: "attached" });
  assert.equal(await dialog.evaluate((el) => el.open), true);
  await dialog.getByRole("button", { name: "ปิด", exact: true }).click();
  await dialog.waitFor({ state: "detached" });

  // On a phone the button lives in the GM info sheet behind the crown icon.
  await viewer.setViewportSize({ width: 390, height: 844 });
  assert.equal(await reveal.isVisible(), false);
  await viewer.getByRole("button", { name: "เปิดข้อมูล GM" }).click();
  await reveal.click();
  await dialog.waitFor({ state: "visible" });
  await dialog.getByRole("button", { name: "กลับไปที่ห้อง" }).click();
  await dialog.waitFor({ state: "detached" });

  // The GM's reset ends the reveal: it closes, and a later game must not bring it back.
  await reveal.click();
  await dialog.waitFor({ state: "visible" });
  gm2.send("reset");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await reveal.count(), 0);

  // A second game on the same page, without a reload: the in-memory modal state was
  // really cleared, so the reveal must not reopen by itself — but it is offered again.
  await viewer.setViewportSize({ width: 1360, height: 800 });
  for (const p of others) p.send("ready");
  await click(viewer, "พร้อมเล่น");
  await wait(() => gm2.s.people.slice(1).filter((a) => a.ready).length === 8);
  await dealDay();
  await voteWolvesOut();
  await viewer.waitForSelector(".room.end");
  assert.equal(await dialog.count(), 0);
  assert.equal(await reveal.count(), 1);
  console.log("PASS: a player opens the game history after the game");
} finally {
  for (const c of clients) c.ws.close();
  await browser?.close();
}
