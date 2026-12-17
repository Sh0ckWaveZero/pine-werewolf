import assert from "node:assert/strict";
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
  await wait(() => client.s || client.error);
  return client;
}
async function wait(check) {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await Bun.sleep(10);
  }
  throw Error("timeout " + check);
}
try {
  const page = await fetch(origin + "?room=ABC123");
  assert.equal(page.url, base.href + "?room=ABC123");
  assert.equal(page.status, 200);
  const assets = [...(await page.text()).matchAll(/(?:href|src)="([^"]+)"/g)];
  assert.ok(assets.length > 0);
  for (const [, src] of assets) {
    const asset = new URL(src, page.url);
    assert.ok(asset.href.startsWith(base.href), asset.href);
    const response = await fetch(asset);
    assert.equal(response.status, 200, asset.href);
    await response.body?.cancel();
  }
  if (
    base.pathname === "/werewolf/" &&
    ["127.0.0.1", "localhost"].includes(base.hostname)
  ) {
    for (const originHeader of [
      "https://game.midseelee.com",
      "https://other.example",
    ]) {
      const accepted = await new Promise((resolve, reject) => {
        const socket = new WebSocket(
          new URL("ws", base).href.replace(/^http/, "ws"),
          {
            headers: { Host: "game.midseelee.com", Origin: originHeader },
          },
        );
        const timeout = setTimeout(
          () => reject(Error("WebSocket timeout")),
          3000,
        );
        socket.onopen = () => {
          clearTimeout(timeout);
          socket.close();
          resolve(true);
        };
        socket.onerror = () => {
          clearTimeout(timeout);
          resolve(false);
        };
      });
      assert.equal(accepted, originHeader === "https://game.midseelee.com");
    }
  }
  const gm = await open({ type: "create", name: "host" });
  const code = gm.s.code;
  const players = [];
  for (let i = 1; i <= 8; i++) {
    const p = await open({ type: "join", name: "p" + i, code });
    players.push(p);
    p.send("ready");
  }
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  assert.ok((await open({ type: "join", name: "extra", code })).error);
  gm.send("start");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "intro"));
  for (const { s } of [gm, ...players]) {
    assert.equal(s.left, 0);
    assert.equal(s.canChat, false);
    assert.ok(s.people.every((a) => !a.role && !a.choice));
    assert.equal(s.people.filter((a) => a.allowed).length, 1);
  }
  players[0].send("skipIntro");
  await Bun.sleep(100);
  assert.equal(gm.s.phase, "intro");
  gm.send("skipIntro");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "deal"));
  for (const p of [gm, ...players]) {
    assert.ok(p.s.people.every((a) => !a.allowed && !a.role));
    assert.equal(p.s.left, 0);
    assert.equal(p.s.canChat, false);
    assert.equal(p.s.targets.length, 0);
  }
  players[0].send("flip");
  await Bun.sleep(9100);
  assert.ok(!gm.s.people.some((a) => a.opened));
  for (const p of players) p.send("flip");
  await wait(() => gm.s.people.filter((a) => a.opened).length === 8);
  for (const p of players) {
    await wait(() => p.s.people.some((a) => a.id === p.s.id && a.role));
    assert.equal(p.s.people.filter((a) => a.role).length, 1);
    p.send("ack");
  }
  await wait(() => [gm, ...players].every((p) => p.s.phase === "night"));
  assert.equal(gm.s.left, 60);
  const wolves = players.filter(
    (p) => p.s.people.filter((a) => a.role).length === 2,
  );
  assert.equal(wolves.length, 2);
  for (const p of players) {
    assert.equal(
      p.s.people.filter((a) => a.role).length,
      wolves.includes(p) ? 2 : 1,
    );
    // Wolves may use media at night and see each other's open mic.
    // Everyone else sees only the GM, so an open wolf mic does not give a wolf away.
    assert.equal(
      p.s.people.filter((a) => a.allowed).length,
      wolves.includes(p) ? 3 : 1,
    );
  }
  assert.equal(gm.s.people.filter((a) => a.allowed).length, 3);
  wolves[0].send("chat", { text: "secret" });
  await wait(() => wolves[1].s.chat.length);
  const ordinary = players.find((p) => !wolves.includes(p));
  ordinary.send("next");
  gm.send("pause");
  await wait(() => ordinary.s.paused);
  assert.equal(ordinary.s.phase, "night");
  assert.equal(ordinary.s.chat.length, 0);
  gm.send("pause");
  async function advance(phase) {
    gm.send("next");
    await wait(() => [gm, ...players].every((p) => p.s.phase === phase));
  }
  for (let i = 0; i < 2; i++) {
    if (i === 0) {
      // Night ends by itself once every acting player has chosen and locked in.
      const actors = players.filter((p) => p.s.targets.length);
      // Wolves hit a villager and the doctor protects the same one, so nobody dies.
      const victim = wolves[0].s.targets[0];
      for (const p of actors) {
        const t = p.s.targets.includes(victim) ? victim : p.s.targets[0];
        p.send("choose", { target: t });
      }
      await wait(() => gm.s.people.filter((a) => a.choice).length === actors.length);
      for (const p of actors) p.send("lock", { value: true });
      await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"));
    } else await advance("dawn");
    await advance("day");
    await advance("vote");
    const target = wolves[i].s.id;
    for (const p of players)
      if (p.s.targets.includes(target)) p.send("choose", { target });
    await wait(
      () => gm.s.people.filter((a) => a.choice === target).length === 7 - i,
    );
    await advance(i ? "end" : "night");
    for (const p of [gm, ...players]) {
      assert.equal(p.s.verdict.kind, "vote_exile");
      // The exiled role stays hidden until the game ends.
      assert.equal(p.s.verdict.targetRole, i ? "wolf" : undefined);
    }
  }
  assert.equal(gm.s.winner, "villagers");
  assert.ok(
    players.every((p) => p.s.people.filter((a) => a.role).length === 8),
  );
  gm.send("reset");
  await wait(() => ordinary.s.phase === "lobby");
  assert.equal(ordinary.s.chat.length, 0);
  console.log(
    "PASS: GM + 8, room capacity, private roles/chat, pause, votes, end and reset",
  );
} finally {
  for (const c of clients) c.ws.close();
}
