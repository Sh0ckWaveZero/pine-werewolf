import assert from "node:assert/strict";

const port = 3210 + Math.floor(Math.random() * 20_000);
const origin = "http://127.0.0.1:" + port;
const child = Bun.spawn(["bun", "src/server/server.ts"], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    // Guests play here: never the sign-in or the database of a local .env file.
    BETTER_AUTH_URL: "", BETTER_AUTH_SECRET: "", DATABASE_URL: "", DISCORD_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "",
    DISCORD_BOT_TOKEN: "", DISCORD_SERVER_ID: "",
    HOST: "127.0.0.1",
    PORT: String(port),
    ROOM_DB_PATH: ":memory:",
  },
  stdout: "pipe",
  stderr: "pipe",
});

let logs = "";
let socket;
let exited = false;
function withTimeout(promise, timeoutMs, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + " timed out")), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

const outputTask = (async () => {
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let ready;
  const listening = new Promise((resolve) => (ready = resolve));
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() || "";
    for (const line of lines) {
      logs += line + "\n";
      if (line.includes('"event":"server.listening"')) ready();
    }
  }
  return listening;
})();
const stderrTask = new Response(child.stderr).text();

try {
  await withTimeout(
    (async () => {
      while (!logs.includes('"event":"server.listening"')) await Bun.sleep(10);
    })(),
    5000,
    "server startup",
  );

  socket = new WebSocket(origin.replace("http", "ws") + "/ws", {
    headers: { Origin: origin },
  });
  await withTimeout(
    new Promise((resolve, reject) => {
      socket.onopen = () =>
        socket.send(JSON.stringify({ type: "create", name: "smoke" }));
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type === "state") resolve(message);
        if (message.type === "error") reject(Error(message.error));
      };
      socket.onerror = () => reject(Error("WebSocket failed to open"));
    }),
    5000,
    "room creation",
  );

  const closed = new Promise((resolve) =>
    socket.addEventListener("close", resolve, { once: true }),
  );
  child.kill("SIGTERM");
  const event = await withTimeout(closed, 5000, "WebSocket drain");
  assert.equal(event.code, 1012);
  const exitCode = await withTimeout(child.exited, 10_000, "server shutdown");
  exited = true;
  await Promise.all([outputTask, stderrTask]);
  assert.equal(exitCode, 0);
  assert.match(logs, /"event":"room.created"/);
  assert.match(logs, /"event":"socket.disconnected","code":1012/);
  assert.match(logs, /"event":"server.shutdown_started"/);
  assert.match(logs, /"event":"server.shutdown_complete"/);
  console.log("PASS SIGTERM drains WebSockets and exits cleanly");
} finally {
  socket?.close();
  if (!exited) {
    child.kill("SIGKILL");
    await Promise.race([child.exited, Bun.sleep(1000)]);
  }
}
