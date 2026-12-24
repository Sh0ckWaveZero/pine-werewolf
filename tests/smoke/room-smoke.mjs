import assert from "node:assert/strict";
const origin = (process.env.ORIGIN || "http://127.0.0.1:3210").replace(
  /\/$/,
  "",
);
const base = new URL(origin + "/");
const clients = [];
async function open(msg, extraHeaders = {}) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: base.origin, ...extraHeaders },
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
  const page = await fetch(origin + "?room=ABC123");
  assert.equal(page.url, base.href + "?room=ABC123");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("cache-control") || "", /no-store/);
  const assets = [...(await page.text()).matchAll(/(?:href|src)="([^"]+)"/g)];
  assert.ok(assets.length > 0);
  const rootPrefix = base.pathname.endsWith("/")
    ? base.pathname
    : base.pathname + "/";
  for (const [, src] of assets) {
    const asset = new URL(src, page.url);
    const assetPath = asset.pathname.startsWith(rootPrefix)
      ? "/" + asset.pathname.slice(rootPrefix.length)
      : asset.pathname;
    assert.ok(asset.href.startsWith(base.href), asset.href);
    const response = await fetch(asset);
    assert.equal(response.status, 200, asset.href);
    const cache = response.headers.get("cache-control") || "";
    if (/^\/assets\/(?:main|chunk)-[a-z0-9]+\.(?:js|css)$/i.test(assetPath)) {
      assert.match(cache, /max-age=31536000/);
      assert.match(cache, /immutable/);
    } else if (
      assetPath === "/forest.webp" ||
      assetPath.startsWith("/assets/")
    ) {
      assert.match(cache, /max-age=0/);
      assert.match(cache, /must-revalidate/);
      assert.doesNotMatch(cache, /immutable/);
    }
    await response.body?.cancel();
  }
  // A refused WebSocket says why, instead of answering like a missing route.
  const refused = await fetch(new URL("ws", base), {
    headers: { Origin: "https://other.example" },
  });
  assert.equal(refused.status, 403);
  assert.match(await refused.text(), /PUBLIC_ORIGIN/);
  assert.equal((await fetch(new URL("health", base))).status, 200);
  if (["127.0.0.1", "localhost"].includes(base.hostname)) {
    const host = base.pathname === "/" ? "play.example" : "games.example";
    const headers = { Host: host, "X-Forwarded-Proto": "https" };
    const preview = await fetch(base, { headers });
    assert.ok((await preview.text()).includes(`content="https://${host}${base.pathname}"`));
    for (const originHeader of [
      `https://${host}`,
      `http://${host}`,
      "https://other.example",
    ]) {
      const accepted = await new Promise((resolve, reject) => {
        const socket = new WebSocket(
          new URL("ws", base).href.replace(/^http/, "ws"),
          {
            headers: { ...headers, Origin: originHeader },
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
      assert.equal(accepted, originHeader === `https://${host}`);
    }
  }
  const gm = await open({ type: "create", name: "host" });
  const code = gm.s.code;
  if (
    process.env.TEST_CREATION_QUOTA === "1" &&
    !process.env.TRUSTED_PROXY_IPS &&
    ["127.0.0.1", "localhost", "::1", "[::1]"].includes(base.hostname)
  ) {
    for (let i = 0; i < 4; i++) {
      const extra = await open(
        { type: "create", name: "quota" + i },
        { "X-Forwarded-For": "198.51.100." + (i + 1) },
      );
      assert.ok(extra.s.code);
    }
    const blocked = await open(
      { type: "create", name: "blocked" },
      { "X-Forwarded-For": "203.0.113.8" },
    );
    assert.match(blocked.error, /สร้างห้องถี่เกินไป/);
  }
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
  async function openingDay() {
    // Deal -> opening day -> opening vote (nobody votes, so nobody is exiled) -> night 1.
    await wait(() => [gm, ...players].every((p) => p.s.phase === "day"));
    assert.equal(gm.s.left, 180);
    assert.equal(gm.s.round, 1);
    assert.equal(gm.s.verdict, undefined);
    gm.send("next");
    await wait(() => [gm, ...players].every((p) => p.s.phase === "vote"));
    gm.send("next");
    await wait(() => [gm, ...players].every((p) => p.s.phase === "night"));
    assert.equal(gm.s.verdict.kind, "vote_none");
  }
  players[0].send("skipIntro");
  await Bun.sleep(100);
  assert.equal(gm.s.phase, "intro");
  gm.send("skipIntro");
  await wait(() => [gm, ...players].every((p) => p.s.phase === "deal"));
  for (const p of [gm, ...players]) {
    assert.ok(p.s.people.every((a) => !a.allowed && (p === gm || !a.role)));
    if (p === gm) assert.equal(p.s.people.filter((a) => a.role).length, 8);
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
  await openingDay();
  assert.equal(gm.s.left, 60);
  assert.equal(gm.s.round, 1);
  const wolves = players.filter((p) =>
    p.s.people.some((a) => a.id === p.s.id && a.role === "wolf"),
  );
  assert.equal(wolves.length, 2);
  for (const p of players) {
    // Wolves know their pack; everyone else knows only themselves.
    assert.equal(p.s.people.filter((a) => a.role).length, wolves.includes(p) ? 2 : 1);
    // Wolves may use media at night and see each other's open mic.
    // Everyone else sees no open mic: the GM talks to the wolves alone until opening up.
    assert.equal(
      p.s.people.filter((a) => a.allowed).length,
      wolves.includes(p) ? 3 : 0,
    );
  }
  const gmHeard = (p) => p.s.people[0].allowed;
  players[0].send("gmPublic", { value: true });
  await Bun.sleep(100);
  assert.equal(gm.s.gmPublic, false);
  gm.send("gmPublic", { value: true });
  await wait(() => players.every(gmHeard));
  assert.equal(players[0].s.gmPublic, undefined);
  gm.send("gmPublic", { value: false });
  await wait(() => players.every((p) => gmHeard(p) === wolves.includes(p)));
  // Left open on purpose: the next night must start private again.
  gm.send("gmPublic", { value: true });
  await wait(() => players.every(gmHeard));
  assert.equal(gm.s.people.filter((a) => a.allowed).length, 3);
  wolves[0].send("chat", { text: "secret" });
  await wait(() => wolves[1].s.chat.some((c) => c.text === "secret" && c.secret));
  assert.ok(gm.s.chat.some((c) => c.text === "secret" && c.secret));
  assert.ok(wolves[1].s.chat.some((c) => c.text === "secret" && c.secret));
  const ordinary = players.find((p) => !wolves.includes(p));
  ordinary.send("next");
  gm.send("pause");
  await wait(() => ordinary.s.paused);
  assert.equal(ordinary.s.phase, "night");
  assert.equal(ordinary.s.chat.filter((c) => c.secret).length, 0);
  gm.send("pause");
  async function advance(phase) {
    gm.send("next");
    await wait(() => [gm, ...players].every((p) => p.s.phase === phase));
  }
  // Night 1 already has actions; here nobody uses them, so nobody dies.
  assert.equal(players.filter((p) => p.s.targets.length).length, 4);
  await advance("dawn");
  assert.equal(gm.s.verdict.kind, "dawn_safe");
  assert.equal(gm.s.people.filter((a) => a.dead).length, 0);
  await advance("day");
  await advance("vote");
  // A tie opens one more ballot, for the tied players only, and that one is final.
  const [first, second, third, fourth] = players.map((p) => p.s.id);
  players[2].send("choose", { target: first });
  players[3].send("choose", { target: second });
  await wait(() => gm.s.voteProgress.cast === 2);
  assert.equal(gm.s.runoff, undefined);
  gm.send("next");
  await wait(() => [gm, ...players].every((p) => p.s.runoff));
  for (const p of [gm, ...players]) {
    assert.equal(p.s.phase, "vote");
    assert.deepEqual([...p.s.runoff].sort(), [first, second].sort());
    assert.equal(p.s.verdict.kind, "dawn_safe");
  }
  assert.equal(gm.s.left, 30);
  assert.equal(gm.s.voteProgress.cast, 0);
  assert.deepEqual([...players[2].s.targets].sort(), [first, second, "abstain"].sort());
  assert.deepEqual(players[0].s.targets, [second, "abstain"]);
  players[0].send("choose", { target: third });
  players[2].send("choose", { target: first });
  players[3].send("choose", { target: second });
  await wait(() => gm.s.voteProgress.cast === 2);
  assert.ok(!gm.s.people.some((a) => a.choice === third || a.choice === fourth));
  await advance("night");
  assert.equal(gm.s.runoff, undefined);
  assert.equal(gm.s.verdict.kind, "vote_none");
  assert.equal(gm.s.verdict.tiedNames.length, 2);
  assert.equal(gm.s.history.at(-1).firstVote.tied.length, 2);
  assert.equal(gm.s.gmPublic, false);
  assert.equal(gm.s.left, 60);
  assert.ok(players.some((p) => p.s.targets.length), "night 2 has actions");
  let victim;
  for (let i = 0; i < 2; i++) {
    if (i === 0) {
      // Night ends by itself once every acting player has chosen and locked in.
      const actors = players.filter((p) => p.s.targets.length);
      // Kill a villager to verify the dawn announcement keeps the role secret.
      victim = gm.s.people.find((a) => a.role === "villager").id;
      for (const p of actors) {
        const t = wolves.includes(p)
          ? victim
          : p.s.targets.find((id) => id !== victim);
        p.send("choose", { target: t });
      }
      await wait(
        () => gm.s.people.filter((a) => a.choice).length === actors.length,
      );
      for (const p of actors) p.send("lock", { value: true });
      await wait(() => [gm, ...players].every((p) => p.s.phase === "dawn"));
    } else await advance("dawn");
    if (i === 0) assert.equal(gm.s.verdict.kind, "dawn_kill");
    for (const p of players) {
      assert.equal(p.s.verdict.targetRole, undefined);
      // Everyone but yourself (and your pack) stays hidden, dead or alive.
      assert.ok(
        p.s.people.every(
          (a) =>
            !a.role ||
            a.id === p.s.id ||
            (wolves.includes(p) && wolves.some((w) => w.s.id === a.id)),
        ),
      );
    }
    await advance("day");
    await advance("vote");
    const target = wolves[i].s.id;
    for (const p of players)
      if (p.s.targets.includes(target)) p.send("choose", { target });
    await wait(
      () => gm.s.people.filter((a) => a.choice === target).length === 6 - i,
    );
    await advance(i ? "end" : "night");
    for (const p of [gm, ...players]) {
      assert.equal(p.s.verdict.kind, "vote_exile");
      // An exiled player's role comes out only when the game is over.
      assert.equal(p.s.verdict.targetRole, i ? "wolf" : undefined);
      if (!i && p !== gm && !wolves.includes(p))
        assert.equal(p.s.people.find((a) => a.id === target).role, undefined);
    }
  }
  assert.equal(gm.s.winner, "villagers");
  assert.ok(
    players.every((p) => p.s.people.filter((a) => a.role).length === 8),
  );
  gm.send("reset");
  await wait(() => ordinary.s.phase === "lobby");
  assert.equal(ordinary.s.chat.length, 0);
  for (const p of players) p.send("ready");
  await wait(() => gm.s.people.slice(1).every((a) => a.ready));
  gm.send("start");
  await wait(() => gm.s.phase === "intro");
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal");
  await Bun.sleep(9100);
  for (const p of players) p.send("flip");
  await wait(() => gm.s.people.filter((a) => a.opened).length === 8);
  for (const p of players) p.send("ack");
  await openingDay();
  assert.equal(gm.s.left, 60);
  assert.equal(gm.s.round, 1);
  console.log(
    "PASS: GM + 8, room capacity, opening day then night 1, chat/media/actions/timeout, private night chat, pause, votes, end and reset",
  );
} finally {
  for (const c of clients) c.ws.close();
}
