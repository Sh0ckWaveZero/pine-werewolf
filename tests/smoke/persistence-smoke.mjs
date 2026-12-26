import { Database } from "bun:sqlite";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "werewolf-restart-"));
const dbPath = join(dir, "rooms.sqlite");
const port = 20000 + Math.floor(Math.random() * 20000);
const origin = "http://127.0.0.1:" + port;
let child;
const logs = [];

async function wait(test, label) {
  for (let i = 0; i < 250; i++) {
    if (test()) return;
    await Bun.sleep(20);
  }
  throw Error("Timed out: " + label);
}

async function start() {
  child = Bun.spawn(["bun", "src/server/server.ts"], {
    env: {
      ...process.env,
      // Guests play here: never the sign-in or the database of a local .env file.
      BETTER_AUTH_URL: "", BETTER_AUTH_SECRET: "", DATABASE_URL: "", DISCORD_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "",
      DISCORD_BOT_TOKEN: "", DISCORD_SERVER_ID: "",
      PORT: String(port),
      HOST: "127.0.0.1",
      PUBLIC_ORIGIN: "",
      ROOM_DB_PATH: dbPath,
    },
    stdout: "pipe",
    stderr: "inherit",
  });
  let listening = false;
  const proc = child;
  void (async () => {
    for await (const chunk of proc.stdout) {
      const text = new TextDecoder().decode(chunk);
      logs.push(...text.split("\n").filter(Boolean));
      if (text.includes("server.listening")) listening = true;
    }
  })();
  await wait(() => listening, "server startup");
}

async function stop(signal = "SIGTERM") {
  child.kill(signal);
  await wait(
    () => child.exitCode !== null || child.signalCode !== null,
    "server shutdown",
  );
  if (signal === "SIGTERM") assert.equal(await child.exited, 0);
}
async function restart(signal) {
  await stop(signal);
  await start();
}

async function open(message) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: origin },
  });
  const c = {
    send(type, fields = {}) {
      ws.send(JSON.stringify({ type, rev: c.s?.rev, ...fields }));
    },
  };
  ws.onopen = () => ws.send(JSON.stringify(message));
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === "state") c.s = m;
    if (m.type === "tick") c.tick = m.left;
    if (m.type === "error") c.error = m.error;
  };
  ws.onclose = (e) => (c.closed = e.code);
  await wait(() => c.s || c.error, message.type);
  return c;
}

try {
  await start();
  let gm = await open({ type: "create", name: "host" });
  const { code, token } = gm.s;
  const resume = (token) => open({ type: "resume", code, token });
  let player = await open({ type: "join", name: "guest", code });
  const guest = player.s.token;
  const id = player.s.id;
  const seat = () => gm.s.people.find((a) => a.id === id);
  player.send("ready");
  await wait(() => seat()?.ready, "ready");
  await restart();
  assert.ok((await resume("invalid")).error);
  gm = await resume(token);
  assert.equal(gm.s.phase, "lobby");
  assert.equal(seat().online, false);
  player = await resume(guest);
  assert.equal(player.s.id, id);
  if (!seat().ready) player.send("ready");
  await wait(() => seat().ready && seat().online, "lobby recovery");
  gm.send("bots");
  await wait(() => gm.s.people.length === 9, "bots");
  gm.send("start");
  await wait(() => gm.s.phase === "intro", "intro");
  await restart();
  player = await resume(guest);
  assert.equal(player.s.phase, "intro");
  assert.equal(player.s.canChat, false);
  gm = await resume(token);
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal", "deal");
  const roles = gm.s.people.map((a) => a.role);
  await restart();
  player = await resume(guest);
  assert.equal(player.s.phase, "deal");
  assert.ok(player.s.people.every((a) => !a.role));
  assert.equal(player.s.canChat, false);
  gm = await resume(token);
  assert.deepEqual(
    gm.s.people.map((a) => a.role),
    roles,
  );
  await Bun.sleep(9200);
  gm.send("finishDeal");
  await wait(() => player.s.phase === "day", "day");
  player.send("chat", { text: "before restart" });
  await wait(() => gm.s.chat.some((c) => c.text === "before restart"), "chat");
  // A role introduction survives a crash: same card, clock still, no pause to undo.
  gm.send("tour", { value: 0 });
  await wait(() => gm.s.tour === 0, "tour");
  gm.send("tour", { value: 2 });
  await wait(() => player.s.tour === 2, "tour step");
  await restart("SIGKILL");
  player = await resume(guest);
  gm = await resume(token);
  assert.equal(player.s.tour, 2);
  assert.equal(gm.s.paused, false);
  assert.equal(gm.s.left, 0);
  await Bun.sleep(2200);
  assert.equal(gm.tick, undefined);
  assert.equal(gm.s.tour, 2);
  gm.send("tour");
  await wait(() => player.s.tour === undefined && player.s.left === 180, "tour finished");
  await wait(() => player.tick < 180, "clock runs again");
  gm.send("next");
  await wait(() => player.s.phase === "vote", "vote");
  const target = player.s.targets[0];
  player.send("choose", { target });
  await wait(() => seat().choice === target, "vote saved");
  gm.send("pause");
  await wait(() => gm.s.paused, "pause");
  const visibleRoles = player.s.people.map((a) => [a.id, a.role]);
  const before = gm.s;
  await restart("SIGKILL");
  gm = await resume(token);
  assert.equal(gm.s.phase, "vote");
  assert.equal(gm.s.paused, true);
  assert.equal(gm.s.left, before.left);
  assert.deepEqual(
    gm.s.people.map((a) => [a.id, a.role]),
    before.people.map((a) => [a.id, a.role]),
  );
  assert.equal(seat().choice, target);
  assert.deepEqual(gm.s.chat, before.chat);
  player = await resume(guest);
  assert.equal(player.s.history, undefined);
  assert.deepEqual(
    player.s.people.map((a) => [a.id, a.role]),
    visibleRoles,
  );
  gm.send("pause");
  await wait(() => !gm.s.paused, "unpause");
  gm.send("next");
  // The bots vote at random: a tie opens a second ballot, which the GM closes too.
  await wait(() => gm.s.phase === "night" || gm.s.runoff, "advance after restart");
  if (gm.s.runoff) gm.send("next");
  await wait(() => player.s.phase === "night", "night after restart");
  await wait(() => gm.s.phase === "night", "GM history");
  gm.send("next");
  await wait(() => gm.s.call === "seer", "second call");
  const history = gm.s.history;
  await restart();
  player = await resume(guest);
  assert.equal(player.s.phase, "night");
  assert.equal(player.s.paused, true);
  assert.equal(player.s.history, undefined);
  gm = await resume(token);
  assert.deepEqual(gm.s.history, history);
  assert.equal(gm.s.call, "seer");
  gm.send("leave");
  await wait(() => gm.closed === 4001, "delete room");
  await restart();
  assert.ok((await resume(token)).error);
  assert.ok((await resume(guest)).error);
  const stale = await open({ type: "create", name: "idle" });
  await stop();
  const db = new Database(dbPath);
  try {
    assert.equal(db.query("SELECT count(*) AS n FROM rooms").get().n, 1);
    db.query(
      "UPDATE rooms SET snapshot = json_set(snapshot, '$.emptySince', ?)",
    ).run(Date.now() - 31 * 60_000);
  } finally {
    db.close();
  }
  await start();
  assert.ok(
    (await open({ type: "resume", code: stale.s.code, token: stale.s.token }))
      .error,
  );
  // A changed seat count survives a restart.
  const sized = await open({ type: "create", name: "sized" });
  sized.send("size", { value: 11 });
  await wait(() => sized.s.size === 11, "seat count");
  await restart();
  const back = await open({
    type: "resume",
    code: sized.s.code,
    token: sized.s.token,
  });
  assert.equal(back.s.size, 11);
  back.send("leave");
  await wait(() => back.closed === 4001, "delete sized room");
  // A room this build cannot read is skipped, kept and reported. It never keeps
  // the server from starting, which used to be a crash on every boot.
  {
    const db = new Database(dbPath);
    try {
      const insert = db.query(
        "INSERT OR REPLACE INTO rooms (code, snapshot, updated_at) VALUES (?, ?, 0)",
      );
      insert.run(
        "BAD001",
        JSON.stringify({ version: 1, code: "BAD001", gm: null, players: [] }),
      );
      insert.run("BAD002", "{not json");
    } finally {
      db.close();
    }
  }
  const logged = logs.length;
  await restart();
  const events = logs.slice(logged);
  assert.ok(events.some((line) => line.includes('"event":"rooms.restore_failed"')));
  assert.ok(events.some((line) => line.includes('"failed":1')));
  assert.ok((await open({ type: "resume", code: "BAD001", token: "any" })).error);
  const kept = new Database(dbPath);
  try {
    assert.equal(kept.query("SELECT count(*) AS n FROM rooms").get().n, 2);
  } finally {
    kept.close();
  }
  console.log(
    "PASS lobby, intro, deal, role introduction, SIGKILL recovery, votes, roles, chat, history, deletion, expiry, seat count, unreadable rows",
  );
} finally {
  if (child) {
    child.kill("SIGKILL");
    await child.exited;
  }
  await rm(dir, { recursive: true, force: true });
}
