import { playNight } from "./night.mjs";
import assert from "node:assert/strict";
const origin = process.env.ORIGIN || "http://127.0.0.1:3447";
const sockets = [];
async function wait(check, ms = 5000) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw Error("Timeout " + check);
    await Bun.sleep(20);
  }
}
async function connect(name, code) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", { headers: { Origin: origin } });
  sockets.push(ws);
  const c = {
    send: (type, target, value) => ws.send(JSON.stringify({ type, target, value, rev: c.s?.rev })),
  };
  ws.onopen = () => ws.send(JSON.stringify({ type: code ? "join" : "create", name, code }));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") c.s = m;
  };
  await wait(() => c.s);
  return c;
}
/** A table of people, plus bots when `seats` is larger, dealt and moved on to its first day. */
async function open(seats, humans, deck) {
  const gm = await connect("Host");
  const change = async (...message) => {
    const rev = gm.s.rev;
    gm.send(...message);
    await wait(() => gm.s.rev !== rev);
  };
  assert.equal(gm.s.rules, "original");
  if (gm.s.size !== seats) {
    gm.send("size", undefined, seats);
    await wait(() => gm.s.size === seats);
  }
  for (const [role, count] of Object.entries({ doctor: 0, seer: 0, ...deck })) {
    // Setting a count it already has changes nothing, so there is no new revision to wait for.
    gm.send("roleCount", role, count);
    await Bun.sleep(40);
  }
  const players = [];
  for (let i = 0; i < humans; i++) players.push(await connect("Player" + i, gm.s.code));
  await change("rules", "classic");
  await change("rules", "original");
  for (const p of players) {
    await wait(() => p.s.rev === gm.s.rev);
    p.send("ready");
  }
  gm.send("bots");
  await wait(() => gm.s.people.length === seats + 1 && gm.s.people.slice(1).every((a) => a.ready));
  const all = [gm, ...players];
  const to = async (phase, action = "next") => {
    const rev = gm.s.rev;
    gm.send(action);
    await wait(() => all.every((p) => p.s.rev > rev && p.s.phase === phase));
  };
  await to("intro", "start");
  await to("deal", "skipIntro");
  await Bun.sleep(9100);
  await to("day", "finishDeal");
  const roleOf = (id) => gm.s.people.find((a) => a.id === id).role;
  const role = (r) => players.filter((p) => roleOf(p.s.id) === r);
  return { gm, players, to, role, roleOf };
}
try {
  const { gm, players, to, role } = await open(8, 8, {
    wolf: 2, witch: 1, hunter: 1, minion: 1, villager: 3,
  });
  const [w1, w2] = role("wolf"), [witch] = role("witch"), [hunter] = role("hunter"), [minion] = role("minion");
  const [v1, v2] = role("villager");
  const seen = (viewer, who) => viewer.s.people.find((a) => a.id === who.s.id);
  // Nobody knows their own side until the GM wakes them on the first night.
  for (const other of [w2, minion]) assert.equal(seen(w1, other).role, undefined);
  assert.equal(minion.s.info, "");
  assert.equal(seen(v1, minion).role, undefined);
  await to("vote");
  await to("night");
  assert.deepEqual(gm.s.calls, ["minion", "wolf", "witch"]);
  assert.ok(minion.s.awake && minion.s.info);
  w1.send("choose", hunter.s.id);
  w1.send("chat", { text: "too early" });
  await Bun.sleep(150);
  assert.equal(seen(w1, w1).choice, undefined, "a sleeping wolf cannot hunt");
  assert.equal(gm.s.chat.length, 0, "or talk to the pack");
  assert.equal(seen(w1, w2).role, undefined);
  await playNight(gm, wait, { stopAt: "wolf" });
  await wait(() => w1.s.awake && w2.s.awake);
  assert.equal(seen(w1, w2).role, "wolf");
  assert.equal(seen(w1, minion).role, "minion");
  w1.send("choose", hunter.s.id);
  await wait(() => seen(w2, w1).choice === hunter.s.id);
  assert.equal(seen(v1, w1).choice, undefined);
  w2.send("choose", hunter.s.id);
  await wait(() => seen(w1, w2).choice === hunter.s.id);
  await to("night");
  assert.deepEqual(gm.s.prey, [hunter.s.id]);
  assert.deepEqual(witch.s.prey, [hunter.s.id]);
  for (const p of players) {
    assert.equal(p.s.stage, "witch");
    if (p === witch) continue;
    assert.ok(!p.s.prey?.length, "only the witch learns who is dying");
    assert.deepEqual(p.s.targets, []);
  }
  v2.send("heal", hunter.s.id);
  witch.send("choose", v1.s.id);
  await wait(() => seen(witch, witch).choice === v1.s.id);
  assert.equal(gm.s.heal, undefined);
  witch.send("heal", hunter.s.id);
  await wait(() => gm.s.heal === hunter.s.id);
  assert.equal(w1.s.heal, undefined);
  witch.send("heal", "");
  await wait(() => gm.s.heal === undefined);
  await to("dawn");
  assert.ok(gm.s.people.find((a) => a.id === hunter.s.id).dead);
  assert.ok(gm.s.people.find((a) => a.id === v1.s.id).dead);
  await to("hunt");
  assert.deepEqual(v2.s.targets, []);
  assert.equal(v2.s.canChat, false);
  hunter.send("choose", w1.s.id);
  await wait(() => seen(hunter, hunter).choice === w1.s.id);
  hunter.send("lock");
  await wait(() => gm.s.phase === "day");
  assert.ok(gm.s.people.find((a) => a.id === w1.s.id).dead);
  console.log("PASS witch privacy and potions, pack picks, known minion, hunter's shot");

  // A mixed pack must still be able to hunt. Six people and six bots nearly always share five wolves.
  for (let attempt = 0; ; attempt++) {
    assert.ok(attempt < 3, "never dealt a mixed pack");
    const { gm, to, role } = await open(12, 6, { wolf: 5, mason: 0, hunter: 0, villager: 7 });
    const pack = () => gm.s.people.filter((a) => a.role === "wolf" && !a.dead);
    const humans = role("wolf");
    if (!humans.length || !pack().some((a) => a.bot)) continue;
    await to("vote");
    const { rev } = gm.s;
    gm.send("next");
    await wait(() => gm.s.rev > rev);
    // Bots vote at random and may tie, which opens a second ballot first.
    if (gm.s.phase === "vote") await to("night");
    await playNight(gm, wait, { stopAt: "wolf" });
    await wait(() => humans.every((p) => p.s.rev === gm.s.rev));
    const target = humans[0].s.targets.at(-1);
    for (const wolf of humans) wolf.send("choose", target);
    await wait(() => pack().every((a) => a.choice === target));
    await playNight(gm, wait);
    assert.ok(gm.s.people.find((a) => a.id === target).dead);
    break;
  }
  console.log("PASS bot wolves follow the person in their pack");
} finally {
  for (const ws of sockets) ws.close();
}
