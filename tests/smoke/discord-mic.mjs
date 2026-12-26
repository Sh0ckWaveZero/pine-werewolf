// Signs players in through a fake Discord, then checks who can mute whom and that a finished game counts.
// Run with bun: it starts its own server and a throwaway PostgreSQL (initdb and pg_ctl must be on PATH).
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { Client } from "pg";
import { introRoles, opensEyes } from "../../src/shared/night.ts";
import { roleCountsFor } from "../../src/shared/roles.ts";
import { playNight } from "./night.mjs";

const port = Number(process.env.PORT || 34120);
const origin = "http://127.0.0.1:" + port;
const dir = await mkdtemp(join(tmpdir(), "werewolf-discord-"));
const mutes = [], logs = [];
const pg = { data: join(dir, "pg"), port: port + 1000 };
const postgres = (action) =>
  $`pg_ctl -D ${pg.data} -w -m fast -l ${join(dir, "pg.log")} -o ${`-p ${pg.port} -k "" -c listen_addresses=127.0.0.1 -c fsync=off`} ${action}`.quiet();
async function query(sql) {
  const client = new Client(`postgres://werewolf@127.0.0.1:${pg.port}/postgres`);
  await client.connect();
  try {
    return (await client.query(sql)).rows;
  } finally {
    await client.end();
  }
}
let server;
async function start(login = true) {
  server = Bun.spawn(["bun", "--no-env-file", "--preload", "./tests/smoke/fake-discord.ts", "src/server/server.ts"], {
    env: {
      PATH: process.env.PATH, PORT: String(port), ROOM_DB_PATH: join(dir, "rooms.sqlite"),
      DISCORD_CLIENT_ID: "app", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot", DISCORD_SERVER_ID: "9",
      BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: "only-for-this-smoke-test-0123456789", DATABASE_URL: `postgres://werewolf@127.0.0.1:${pg.port}/postgres`,
    },
    stdout: "pipe", stderr: "pipe",
  });
  for (const stream of [server.stdout, server.stderr]) (async () => {
    let text = "";
    for await (const bytes of stream) {
      text += new TextDecoder().decode(bytes);
      const lines = text.split("\n");
      text = lines.pop();
      logs.push(...lines);
      mutes.push(...lines.filter((l) => l.startsWith("MUTE ")).map((l) => l.slice(5)));
    }
  })();
  await wait(() => fetch(origin + "/health").then((r) => r.ok, () => false), "server");
  if (login) await wait(async () => (await (await fetch(origin + "/discord/me")).json()).login, "sign-in ready");
}
async function wait(check, what, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(15)) if (await check()) return;
  throw Error("timeout: " + what);
}
const jar = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
async function signIn(id, checked = false) {
  const out = await fetch(origin + "/discord/login?room=ABC123", { redirect: "manual" });
  const authorize = new URL(out.headers.get("location"));
  assert.equal(authorize.searchParams.get("redirect_uri"), origin + "/discord/callback");
  assert.equal(authorize.searchParams.get("scope"), "identify", "the game never asks for an email address");
  assert.equal(authorize.searchParams.get("prompt"), "consent", "signing in again asks which account");
  const callback = (cookie) =>
    fetch(`${origin}/discord/callback?code=${id}&state=${authorize.searchParams.get("state")}`, {
      redirect: "manual", headers: cookie ? { cookie } : {},
    });
  // Another browser that is handed this link must not end up signed in.
  if (id === 101 && !checked) {
    const stolen = await callback();
    assert.match(stolen.headers.get("location"), /discord=failed/);
    assert.ok(!stolen.headers.getSetCookie().some((c) => c.startsWith("werewolf.session_token=ey") || /session_token=[^;]/.test(c)));
    return signIn(id, true);
  }
  const back = await callback(jar(out));
  assert.equal(back.headers.get("location"), origin + "/?room=ABC123");
  const session = back.headers.getSetCookie().find((c) => c.startsWith("werewolf.session_token="));
  assert.match(session, /HttpOnly/i);
  assert.match(session, /SameSite=Lax/i);
  return session.split(";")[0];
}
async function open(message, cookie) {
  const client = { raw: [], send: (type, fields = {}) => client.ws.send(JSON.stringify({ type, rev: client.s?.rev, ...fields })) };
  client.ws = new WebSocket(origin.replace("http", "ws") + "/ws", { headers: { Origin: origin, ...(cookie && { cookie }) } });
  client.ws.onopen = () => client.ws.send(JSON.stringify(message));
  client.ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === "state") { client.s = m; client.raw.push(data); }
    if (m.type === "error") client.error = m.error;
  };
  await wait(() => client.s || client.error, "join");
  return client;
}
const profile = async (cookie) => (await (await fetch(origin + "/discord/me", { headers: { cookie } })).json()).me;

try {
  await $`initdb -D ${pg.data} -U werewolf -A trust -E UTF8 --no-locale`.quiet();
  // The database comes up after the game: nobody can take a seat yet, and signing in starts working by itself.
  await start(false);
  assert.deepEqual(await (await fetch(origin + "/discord/me")).json(), { login: false, microphones: true });
  assert.match((await open({ type: "create", name: "Early" })).error, /Discord/);
  await postgres("start");
  await wait(async () => (await (await fetch(origin + "/discord/me")).json()).login, "sign-in after the database", 9000);
  const elsewhere = await fetch(origin + "/werewolf/discord/login", { redirect: "manual" });
  assert.equal(new URL(elsewhere.headers.get("location")).searchParams.get("redirect_uri"), origin + "/werewolf/discord/callback");
  const broken = await fetch(origin + "/discord/login", { redirect: "manual" });
  const lost = await fetch(`${origin}/discord/callback?code=500&state=${new URL(broken.headers.get("location")).searchParams.get("state")}`, {
    redirect: "manual", headers: { cookie: jar(broken) },
  });
  assert.equal(lost.headers.get("location"), origin + "/?discord=failed");
  const cookies = [await signIn(101), await signIn(102), await signIn(103)];
  const gmCookie = await signIn(200);
  assert.match((await open({ type: "create", name: "Nobody" })).error, /Discord/, "a room needs an account");
  assert.match((await open({ type: "create", name: "Forged" }, "werewolf.session_token=forged")).error, /Discord/);
  const gm = await open({ type: "create", name: "GM" }, gmCookie);
  const code = gm.s.code;
  const [a, b, c] = [
    await open({ type: "join", code, name: "A" }, cookies[0]),
    await open({ type: "join", code, name: "B" }, cookies[1]),
    await open({ type: "join", code, name: "C" }, cookies[2]),
  ];
  assert.match((await open({ type: "join", code, name: "Guest" })).error, /Discord/, "a seat needs an account");
  // A page that connected while the database was away is asked again, not turned away.
  await postgres("stop");
  const early = { ws: new WebSocket(origin.replace("http", "ws") + "/ws", { headers: { Origin: origin, cookie: cookies[1] } }) };
  await wait(() => early.ws.readyState === 1, "connected without the database");
  await postgres("start");
  early.ws.onmessage = ({ data }) => { early.answer ??= JSON.parse(data); };
  early.ws.send(JSON.stringify({ type: "create", name: "Early" }));
  await wait(() => early.answer, "asked again");
  assert.equal(early.answer.type, "state");
  early.ws.close();
  const guest = await open({ type: "join", code, name: "Guest" }, cookies[1]);
  const twice = await open({ type: "join", code, name: "Twice" }, cookies[0]);
  assert.equal(twice.s.linked, false, "one account holds one seat");
  const mic = (client) => gm.s.mics.find((m) => m.id === client.s.id);
  assert.equal(mic(a).discord, "discord-101");
  assert.equal(mic(guest).discord, undefined);

  // Another room's GM, a player, and an order for an unconnected seat reach nobody.
  const otherGm = await open({ type: "create", name: "Other" }, gmCookie);
  otherGm.send("mic", { target: a.s.id, value: true });
  b.send("mic", { target: a.s.id, value: true });
  gm.send("mic", { target: guest.s.id, value: true });
  gm.send("mic", { target: "101", value: true });
  await Bun.sleep(200);
  assert.deepEqual(mutes, []);

  gm.send("mic", { target: a.s.id, value: true });
  await wait(() => mic(a).muted && a.s.voiceOff, "A muted and told so");
  await Bun.sleep(100);
  for (const other of [b, c, guest, gm]) assert.equal(other.s.voiceOff, undefined, "only A is told");
  gm.send("mic", { target: "all", value: true });
  await wait(() => mic(b).muted && mic(c).error, "everyone ordered");
  assert.equal(mic(c).error, "notInVoice");
  assert.equal(mic(c).muted, false);
  assert.equal(c.s.voiceOff, undefined, "a refused order is not announced");

  // One account, one seat: moving to another lobby takes the microphone away from the first GM.
  mutes.length = 0;
  const roomX = await open({ type: "create", name: "X" }, gmCookie), roomY = await open({ type: "create", name: "Y" }, gmCookie);
  const cookieD = await signIn(104);
  const inX = await open({ type: "join", code: roomX.s.code, name: "D" }, cookieD);
  roomX.send("mic", { target: inX.s.id, value: true });
  await wait(() => mutes.includes("104 true"), "D muted in X");
  const inY = await open({ type: "join", code: roomY.s.code, name: "D" }, cookieD);
  await wait(() => mutes.at(-1) === "104 false" && !inX.s.linked, "X lets go of D");
  assert.equal(inY.s.linked, true);
  mutes.length = 0;
  roomX.send("mic", { target: inX.s.id, value: true });
  roomX.send("mic", { target: "all", value: true });
  await Bun.sleep(150);
  assert.deepEqual(mutes, []);
  for (const client of [inX, inY, roomX, roomY]) client.ws.close();

  // The order outlives a restart, and so does the GM's power to undo it.
  server.kill("SIGKILL");
  await server.exited;
  await start();
  const resume = (client, cookie) => open({ type: "resume", code, token: client.s.token }, cookie);
  let c2;
  const g2 = await resume(gm), a2 = await resume(a, cookies[0]), b2 = await resume(b, cookies[1]);
  c2 = await resume(c, cookies[2]);
  const guest2 = await resume(guest), twice2 = await resume(twice);
  const mic2 = (client) => g2.s.mics.find((m) => m.id === client.s.id);
  assert.equal(mic2(a2).muted, true);
  assert.equal(a2.s.voiceOff, true, "still told after a restart");
  assert.ok(a2.s.people.find((p) => p.id === g2.s.id).picture, "the GM's picture survives a restart");

  // Someone removed from the room is unmuted, because no GM could do it afterwards.
  mutes.length = 0;
  g2.send("remove", { target: b2.s.id });
  await wait(() => mutes.includes("102 false"), "removed player unmuted");
  const b3 = await open({ type: "join", code, name: "B" }, cookies[1]);

  const people = [a2, b3, c2, guest2, twice2];
  g2.send("size", { value: 6 });
  await wait(() => g2.s.size === 6, "six seats");
  g2.send("bots");
  await wait(() => g2.s.people.length === 7, "bots");
  for (const p of people) p.send("ready");
  await wait(() => g2.s.people.slice(1).every((p) => p.ready), "ready");
  g2.send("start");
  await wait(() => g2.s.phase === "intro", "intro");
  g2.send("skipIntro");
  await wait(() => g2.s.phase === "deal", "deal");
  // The game's own moves wait during the deal; the microphones do not.
  mutes.length = 0;
  g2.send("mic", { target: "all", value: true });
  await wait(() => mutes.includes("101 true") && mutes.includes("102 true"), "muted during the deal");
  // A muted player cannot get another room's GM to undo it while this game is on.
  const escape = await open({ type: "create", name: "Escape" }, gmCookie);
  const second = await open({ type: "join", code: escape.s.code, name: "A" }, cookies[0]);
  assert.equal(second.s.linked, false);
  mutes.length = 0;
  for (const target of [second.s.id, "all"]) escape.send("mic", { target, value: false });
  await Bun.sleep(150);
  assert.deepEqual(mutes, []);
  await Bun.sleep(9000);
  g2.send("finishDeal", { value: 0 });
  await wait(() => g2.s.tour === 0, "the wake-up round");
  // One press per role: whoever is asleep is muted before the awake role is opened.
  g2.send("mic", { target: "all", value: false });
  await wait(() => !mic2(a2).muted && !mic2(b3).muted, "everyone hears the welcome");
  const wakes = introRoles(g2.s.counts ?? roleCountsFor(g2.s.size, g2.s.deck));
  const idle = () => g2.s.mics.every((m) => !m.busy);
  let talked = 0;
  for (const [i, role] of wakes.entries()) {
    g2.send("tour", { value: i + 1 });
    await wait(() => g2.s.tour === i + 1, role);
    const roleOf = (p) => g2.s.people.find((x) => x.id === p.s.id).role;
    const [aUp, bUp, cUp] = [a2, b3, c2].map((p) => opensEyes(roleOf(p), role));
    mutes.length = 0;
    a2.send("mic", { target: "awake", value: false });
    await Bun.sleep(80);
    assert.deepEqual(mutes, [], "only the GM opens a role");
    g2.send("mic", { target: "awake", value: false });
    // C is linked but outside the voice channel: the others are muted all the same.
    if (aUp || bUp || cUp) {
      talked++;
      await Bun.sleep(80);
      await wait(() => idle() && mic2(a2).muted === !aUp && mic2(b3).muted === !bUp, "only " + role + " can talk");
      assert.equal(!!a2.s.voiceOff, !aUp);
      const opened = mutes.findIndex((m) => m.endsWith("false"));
      assert.ok(!mutes.slice(Math.max(0, opened)).some((m) => m.endsWith("true")) || opened < 0, "muted before opened: " + mutes);
    } else {
      await Bun.sleep(80);
      assert.deepEqual(mutes, [], "nobody to open for " + role);
    }
  }
  assert.ok(talked > 0);
  g2.send("mic", { target: "all", value: true });
  await Bun.sleep(80);
  await wait(() => idle() && mic2(a2).muted && mic2(b3).muted, "all quiet");
  g2.send("tour");
  await wait(() => g2.s.phase === "day" && g2.s.tour === undefined, "day");

  // Signing out mid-game closes the page and its saved token. Only the same account gets the seat back.
  const seatC = c2.s.id, tokenC = c2.s.token;
  await fetch(origin + "/discord/logout", { method: "POST", headers: { cookie: cookies[2], origin } });
  await wait(() => c2.ws.readyState === 3, "the game page closes");
  assert.match((await open({ type: "resume", code, token: tokenC })).error, /เซสชัน/);
  assert.match((await open({ type: "resume", code, token: tokenC }, cookieD)).error, /เซสชัน/);
  assert.match((await open({ type: "join", code, name: "C" }, cookieD)).error, /เริ่มแล้ว/, "nobody else gets the seat");
  cookies[2] = await signIn(103);
  c2 = await open({ type: "join", code, name: "Whatever" }, cookies[2]);
  assert.equal(c2.s.id, seatC);
  assert.equal(c2.s.linked, true);
  assert.notEqual(c2.s.token, tokenC);

  // B walks out first, while the game is surely still on. Whoever stays to the end earns XP.
  for (const p of [b3, guest2, twice2]) p.send("leave");
  await wait(() => g2.s.phase === "end" || g2.s.people.filter((p) => p.fate === "left").length === 3, "left");
  assert.equal(mic2(b3)?.discord, "discord-102", "the GM still reaches someone who left mid-game");
  if (g2.s.phase !== "end") {
    mutes.length = 0;
    g2.send("mic", { target: "all", value: true });
    await wait(() => mutes.includes("101 true"), "A muted again");
    await Bun.sleep(100);
    assert.ok(!mutes.includes("102 true"), "muting everyone skips who already left");
  }
  // The member database is away when the game ends. The result waits and arrives later.
  const ended = g2.s.phase === "end";
  if (!ended) await postgres("stop");
  for (let i = 0; g2.s.phase !== "end" && i < 200; i++) {
    if (g2.s.phase === "night") await playNight(g2, (check) => wait(check, "next call"));
    else {
      const { rev } = g2.s;
      const target = g2.s.phase === "vote" && g2.s.people.find((p) => !p.dead && p.id !== a2.s.id && p.id !== g2.s.id)?.id;
      if (target) for (const p of [a2, c2]) p.send("choose", { target });
      await Bun.sleep(20);
      g2.send("next");
      await wait(() => g2.s.rev !== rev, "next phase");
    }
  }
  assert.equal(g2.s.phase, "end");
  // Both were muted going in. The end opens everyone, also whoever left, without the GM.
  await wait(() => idle() && !mic2(a2).muted && !mic2(b3).muted && !a2.s.voiceOff, "everyone can talk after the game");
  // Only once: an order the GM gives afterwards stands.
  for (const p of [a2, b3]) g2.send("mic", { target: p.s.id, value: true });
  await wait(() => idle() && mic2(a2).muted && mic2(b3).muted, "muted again by the GM");
  a2.send("chat", { text: "gg", rev: a2.s.rev });
  await Bun.sleep(200);
  assert.ok(mic2(a2).muted && mic2(b3).muted, "the game does not undo it");
  if (!ended) {
    await Bun.sleep(300);
    await postgres("start");
  }
  await wait(async () => (await profile(cookies[0]))?.games, "the result reaches PostgreSQL", 20_000);
  const won = g2.s.winners.includes(a2.s.id);
  assert.deepEqual(await profile(cookies[0]), { name: "discord-101", image: "https://cdn.discordapp.com/embed/avatars/0.png", xp: won ? 50 : 25, games: 1, wins: won ? 1 : 0 });
  assert.equal((await profile(cookies[1])).games, 0, "leaving early earns nothing");
  await wait(() => a2.s.earned, "the end screen shows the XP");
  assert.deepEqual(a2.s.earned, { gained: won ? 50 : 25, total: won ? 50 : 25 });
  assert.equal(b3.s?.earned, undefined, "nothing to show for leaving early");
  assert.equal(g2.s.earned, undefined, "the GM earns nothing");

  mutes.length = 0;
  g2.send("reset");
  await wait(() => mutes.includes("102 false"), "a seat dropped on reset is unmuted");
  const foreign = await fetch(origin + "/discord/logout", { method: "POST", headers: { cookie: cookies[0], origin: "https://evil.example" } });
  assert.equal(foreign.status, 403);
  // The table sees the GM's picture and nobody else's.
  for (const client of [gm, a, b])
    assert.deepEqual(client.s.people.filter((p) => p.picture).map((p) => p.id), [gm.s.id]);

  const [stored] = await query(`select u.email, a.access_token from "user" u join account a on a.user_id = u.id where a.account_id = '101'`);
  assert.equal(stored.email, "101@discord.invalid");
  assert.notEqual(stored.access_token, "101", "Discord's token is encrypted at rest");
  const out = await fetch(origin + "/discord/logout", { method: "POST", headers: { cookie: cookies[0], origin } });
  assert.equal(out.status, 200);
  await wait(() => mutes.includes("101 false") && !mic2(a2).discord, "signing out frees the microphone");
  await wait(() => a2.ws.readyState === 3, "signing out leaves the room");
  // The GM too, across a restart: their controls do not stay behind on a shared computer.
  const tokenG = g2.s.token;
  await fetch(origin + "/discord/logout", { method: "POST", headers: { cookie: gmCookie, origin } });
  await wait(() => g2.ws.readyState === 3, "the GM's page closes");
  server.kill("SIGKILL");
  await server.exited;
  await start();
  assert.match((await open({ type: "resume", code, token: tokenG })).error, /เซสชัน/);
  const g3 = await open({ type: "join", code, name: "GM" }, await signIn(200));
  assert.equal(g3.s.gm, true, "the GM signs in again and has the room back");
  assert.equal(await profile(cookies[0]), undefined, "the session is gone, not only its cookie");

  // No player was ever told a Discord name or id, or the GM's microphone list.
  for (const p of [a, b, c, guest, twice, inX, inY, second, ...people])
    for (const raw of p.raw) assert.doesNotMatch(raw, /discord-|"mics"|"muted"|"10[1234]"/);
  assert.doesNotMatch(logs.join("\n"), /only-for-this-smoke|session_token|discord-1|(?<!INTERNAL_)SERVER_ERROR|params:/);
  console.log("PASS sign-in, seat links, GM-only microphones, deal, restart, release on removal, reset and sign-out, XP once");
} finally {
  server?.kill("SIGKILL");
  await server?.exited;
  await postgres("stop").catch(() => {});
  await rm(dir, { recursive: true, force: true });
}
