// Runs only against an explicitly configured remote LiveKit project.
import { RoomServiceClient } from "livekit-server-sdk";
const {
  LIVEKIT_URL: url,
  LIVEKIT_API_KEY: key,
  LIVEKIT_API_SECRET: secret,
} = process.env;
if (!url?.startsWith("wss://") || !key || !secret)
  throw Error("ตั้งค่า LiveKit Cloud ใน .env.cloud ก่อนเปิดห้องออนไลน์");
const client = new RoomServiceClient(
  url.replace(/^wss:/, "https:"),
  key,
  secret,
);
await client.listRooms(["ww-connectivity-check"]);
const port = Number(process.env.PORT || 3230);
const tunnel = Bun.spawn(
  [
    "cloudflared",
    "tunnel",
    "--no-autoupdate",
    "--url",
    "http://127.0.0.1:" + port,
  ],
  { stderr: "pipe", stdout: "ignore" },
);
let server: ReturnType<typeof Bun.spawn> | undefined;
function stop() {
  server?.kill();
  tunnel.kill();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
let output = "";
try {
  for await (const bytes of tunnel.stderr) {
    output = (output + new TextDecoder().decode(bytes)).slice(-8192);
    const origin = output.match(
      /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/,
    )?.[0];
    if (!origin || server) continue;
    server = Bun.spawn(["bun", "src/server/server.ts"], {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: String(port),
        PUBLIC_ORIGIN: origin,
      },
      stdout: "inherit",
      stderr: "inherit",
    });
    void server.exited.then(() => tunnel.kill());
    console.log("Werewolf HTTPS", origin);
  }
  if (!server) throw Error("สร้าง Cloudflare Tunnel ไม่สำเร็จ");
} finally {
  stop();
}
