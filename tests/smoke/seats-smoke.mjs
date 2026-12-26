import assert from "node:assert/strict";
// Rooms of six and twelve: the GM picks the seats and the table follows.
const origin = (process.env.ORIGIN || "http://127.0.0.1:3210").replace(
  /\/$/,
  "",
);
const base = new URL(origin + "/");
const clients = [];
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
  ws.onclose = (e) => (client.closed = e.code);
  for (let i = 0; i < 300 && !client.s && !client.error; i++)
    await Bun.sleep(10);
  if (!client.s && !client.error) throw Error("timeout: " + msg.type);
  return client;
}
async function wait(check, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (check()) return;
    await Bun.sleep(10);
  }
  throw Error("timeout after " + timeoutMs + "ms: " + label);
}

try {
  // Twelve seats filled with bots: three wolves, a longer day, a fixed table once begun.
  let gm = await open({ type: "create", name: "host" });
  assert.equal(gm.s.size, 8);
  gm.send("bots");
  await wait(() => gm.s.people.length === 9, "eight bots");
  gm.send("size", { value: 6 });
  await wait(() => gm.s.size === 6, "six seats");
  // Bots that no longer fit leave; a full room turns the next player away.
  assert.equal(gm.s.people.length, 7);
  assert.ok(gm.s.people.slice(1).every((a) => a.bot));
  assert.ok((await open({ type: "join", name: "late", code: gm.s.code })).error);
  // Requests outside the range stop at its edges; one that is not a number changes nothing.
  gm.send("size", { value: 5 });
  await wait(() => gm.s.size === 6, "below the minimum stops at six");
  gm.send("size", { value: 99 });
  gm.send("size", { value: "many" });
  await wait(() => gm.s.size === 12, "above the maximum stops at twelve");
  gm.send("size", { value: "many" });
  gm.send("bots");
  await wait(() => gm.s.people.length === 13, "twelve bots");
  // The table is fixed once the game has begun.
  gm.send("start");
  await wait(() => gm.s.phase === "intro", "intro");
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal", "deal");
  const roles = gm.s.people.slice(1).map((a) => a.role);
  assert.equal(roles.filter((role) => role === "wolf").length, 3);
  assert.ok(roles.every(Boolean));
  await Bun.sleep(9200);
  gm.send("finishDeal");
  await wait(() => gm.s.phase === "day", "day");
  assert.equal(gm.s.left, 300);
  gm.send("size", { value: 6 });
  await Bun.sleep(150);
  assert.equal(gm.s.size, 12);
  assert.equal(gm.s.voteProgress, undefined);
  gm.send("leave");
  await wait(() => gm.closed === 4001, "close room");

  // Six seats with six people: two wolves, the plain day, and a vote count for everyone alike.
  gm = await open({ type: "create", name: "host6" });
  const code = gm.s.code;
  gm.send("size", { value: 6 });
  await wait(() => gm.s.size === 6, "six seats");
  const players = [];
  for (let i = 1; i <= 6; i++) {
    const p = await open({ type: "join", name: "p" + i, code });
    assert.equal(p.s.size, 6);
    players.push(p);
    p.send("ready");
  }
  assert.ok((await open({ type: "join", name: "extra", code })).error);
  // People keep their seats: the table stops at seven while seven people are here,
  // and shrinks again once the seventh leaves.
  gm.send("size", { value: 8 });
  await wait(() => gm.s.size === 8, "eight seats");
  const seventh = await open({ type: "join", name: "p7", code });
  gm.send("size", { value: 6 });
  await wait(() => gm.s.size === 7, "the table stops at the people present");
  seventh.send("leave");
  await wait(() => seventh.closed === 4001, "the seventh leaves");
  gm.send("size", { value: 6 });
  await wait(() => gm.s.size === 6, "six seats again");
  await wait(() => gm.s.people.slice(1).every((a) => a.ready), "ready");
  gm.send("start");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "intro"), "intro");
  gm.send("skipIntro");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "deal"), "deal");
  assert.equal(
    gm.s.people.slice(1).filter((a) => a.role === "wolf").length,
    2,
  );
  await Bun.sleep(9200);
  for (const p of players) p.send("flip");
  await wait(() => gm.s.people.slice(1).every((a) => a.opened), "cards opened");
  const wolves = players.filter(
    (p) => p.s.people.find((a) => a.id === p.s.id).role === "wolf",
  );
  assert.equal(wolves.length, 2);
  for (const p of players) p.send("ack");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "day"), "day");
  assert.equal(gm.s.tour, 0, "once everyone has seen their card the GM wakes the roles");
  gm.send("tour");
  await wait(() => gm.s.tour === undefined, "introduction skipped");
  assert.equal(gm.s.left, 180);
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "vote"), "vote");
  for (const p of [gm, ...players])
    assert.deepEqual(p.s.voteProgress, { cast: 0, total: 6 });
  players[0].send("choose", { target: players[1].s.id });
  await wait(
    () => [gm, ...players].every((p) => p.s.voteProgress.cast === 1),
    "one ballot counted",
  );
  for (const p of [gm, ...players]) {
    assert.deepEqual(p.s.voteProgress, { cast: 1, total: 6 });
    // The count says how many voted; a ballot stays with its voter and the GM.
    const own = p === gm || p === players[0] ? 1 : 0;
    assert.equal(p.s.people.filter((a) => a.choice).length, own);
  }
  gm.send("leave");
  await wait(() => gm.closed === 4001, "close room");
  console.log(
    "PASS: seat picker and its limits, bots that no longer fit, full rooms, two and three wolves, day length, a fixed table in play, vote progress",
  );
} finally {
  for (const c of clients) c.ws.close();
}
