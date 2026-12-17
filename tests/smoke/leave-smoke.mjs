import assert from "node:assert/strict";
const origin = (process.env.ORIGIN || "http://127.0.0.1:3210").replace(/\/$/, "");
const clients = [];
async function open(msg) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: new URL(origin).origin },
  });
  const c = {
    ws,
    closed: 0,
    send(type, f = {}) {
      ws.send(JSON.stringify({ type, rev: this.s?.rev, ...f }));
    },
  };
  clients.push(c);
  ws.onopen = () => ws.send(JSON.stringify(msg));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "state") c.s = m;
    if (m.type === "error") c.error = m.error;
  };
  ws.onclose = (e) => (c.closed = e.code);
  await wait(() => c.s || c.error);
  return c;
}
async function wait(check) {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await Bun.sleep(10);
  }
  throw Error("timeout " + check);
}
try {
  const gm = await open({ type: "create", name: "host" });
  const code = gm.s.code;
  const players = [];
  for (let i = 1; i <= 8; i++) {
    const p = await open({ type: "join", name: "p" + i, code });
    players.push(p);
    p.send("ready");
  }
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  // Lobby: leaving removes the seat.
  players[7].send("leave");
  await wait(() => players[7].closed === 4001);
  await wait(() => gm.s.people.length === 8);
  assert.ok(!gm.s.people.some((a) => a.name === "p8"));
  players.pop();
  const p8 = await open({ type: "join", name: "p8", code });
  players.push(p8);
  p8.send("ready");
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  // Intro: leaving cancels the countdown and removes the seat.
  gm.send("start");
  await wait(() => gm.s.phase === "intro");
  players[6].send("leave");
  await wait(() => gm.s.phase === "lobby");
  assert.equal(gm.s.people.length, 8);
  players.splice(6, 1);
  const p7 = await open({ type: "join", name: "p7", code });
  players.push(p7);
  p7.send("ready");
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  gm.send("start");
  await wait(() => gm.s.phase === "intro");
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal");
  await Bun.sleep(9100);
  for (const p of players) p.send("flip");
  await wait(() => gm.s.people.filter((a) => a.opened).length === 8);
  for (const p of players) p.send("ack");
  await wait(() => gm.s.phase === "night");
  assert.equal(gm.s.round, 1);
  // In game: leaving forfeits for good and the token stops working.
  const leaver = players[0];
  const { id, token } = leaver.s;
  leaver.send("leave");
  await wait(() => leaver.closed === 4001);
  await wait(() => gm.s.people.find((a) => a.id === id)?.dead);
  const seat = gm.s.people.find((a) => a.id === id);
  assert.equal(seat.fate, "left");
  assert.equal(seat.online, false);
  assert.equal(gm.s.people.length, 9);
  assert.equal(gm.s.phase, "night");
  const back = await open({ type: "resume", code, token });
  assert.ok(back.error, "resume must fail after leaving");
  gm.send("reset");
  console.log("PASS: leaving removes the player (lobby, intro, in game)");
} finally {
  for (const c of clients) c.ws.close();
}
