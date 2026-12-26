import { playNight } from "./night.mjs";
import assert from "node:assert/strict";
const origin = process.env.ORIGIN || "http://127.0.0.1:3447";
const sockets = [];
async function wait(check, ms = 4000) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw Error("Timeout " + check);
    await Bun.sleep(20);
  }
}
async function connect(name, code) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: origin },
  });
  sockets.push(ws);
  const c = {
    send(type, target, value) {
      ws.send(JSON.stringify({ type, target, value, rev: c.s?.rev }));
    },
  };
  ws.onopen = () =>
    ws.send(JSON.stringify({ type: code ? "join" : "create", name, code }));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") c.s = m;
  };
  await wait(() => c.s);
  return c;
}
try {
  const gm = await connect("Host");
  for (const [role, count] of Object.entries({
    wolf: 1,
    doctor: 0,
    seer: 0,
    villager: 0,
    hag: 1,
    mason: 2,
    ghost: 1,
    cursed: 1,
    cupid: 1,
    vampire: 1,
  })) {
    const rev = gm.s.rev;
    gm.send("roleCount", role, count);
    await wait(() => gm.s.rev !== rev);
  }
  const players = await Promise.all(
    Array.from({ length: 8 }, (_, i) => connect("Player" + i, gm.s.code)),
  );
  for (const p of players) {
    assert.equal(p.s.power, undefined);
    p.send("ready");
  }
  await wait(() => gm.s.people.slice(1).every((a) => a.ready));
  const advance = async (phase, action = "next") => {
    gm.send(action);
    await wait(() => [gm, ...players].every((p) => p.s.phase === phase));
  };
  await advance("intro", "start");
  await advance("deal", "skipIntro");
  await Bun.sleep(9100);
  await advance("day", "finishDeal");
  const role = (r) =>
    players.filter((p) => gm.s.people.find((a) => a.id === p.s.id).role === r);
  const [ghost] = role("ghost"),
    [hag] = role("hag"),
    [wolf] = role("wolf"),
    [cursed] = role("cursed"),
    [m1, m2] = role("mason");
  assert.equal(ghost.s.people.filter((a) => a.role).length, 8);
  assert.equal(hag.s.people.filter((a) => a.role).length, 1);
  assert.equal(m1.s.info, "");
  ghost.send("signal", "ใช่");
  await wait(() => hag.s.signal === "ใช่");
  ghost.send("signal", "ไม่ใช่");
  gm.send("accuse", m1.s.id);
  await wait(() => gm.s.trial === m1.s.id);
  assert.equal(hag.s.signal, "ใช่");
  await advance("vote");
  await advance("night");
  // The masons meet when the GM wakes them, not before.
  assert.equal(m2.s.info, "");
  assert.equal(gm.s.call, "cupid");
  await playNight(gm, wait, { stopAt: "mason" });
  await wait(() => m2.s.awake);
  assert.equal(hag.s.awake, false);
  assert.ok(m2.s.info.includes(m1.s.people.find((a) => a.id === m1.s.id).name));
  assert.equal(m2.s.trial, m1.s.id);
  assert.equal(hag.s.trial, undefined);
  m2.send("jury", undefined, true);
  await wait(() => m2.s.juryVote);
  const picks = { hag: [hag, wolf.s.id], wolf: [wolf, cursed.s.id] };
  await playNight(gm, wait, {
    act: async (call) => {
      const [p, target] = picks[call] ?? [];
      if (!p) return;
      await wait(() => p.s.awake);
      p.send("choose", target);
      await wait(() => gm.s.people.find((a) => a.id === p.s.id).choice === target);
    },
  });
  await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"));
  assert.ok(m1.s.lost);
  assert.ok(wolf.s.away);
  assert.ok(!wolf.s.canChat);
  assert.ok(cursed.s.notice.includes("สาป"));
  assert.equal(hag.s.notice, undefined);
  cursed.send("ackRole");
  await wait(() => !cursed.s.notice);
  gm.send("recall");
  await wait(() => wolf.s.recalled && !wolf.s.away);
  await advance("day");
  await advance("vote");
  assert.deepEqual(wolf.s.targets, []);
  assert.ok(!hag.s.targets.includes(wolf.s.id));
  await advance("night");
  assert.ok(cursed.s.notice.includes("หมาป่า"));
  assert.equal(cursed.s.people.find((a) => a.id === cursed.s.id).role, "wolf");
  assert.equal(hag.s.history, undefined);
  console.log(
    "PASS private Mason ballot, Ghost signal, exile, recall, vote, curse and acknowledgement",
  );
} finally {
  for (const ws of sockets) ws.close();
}
