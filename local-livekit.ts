// Local-only SFU. Keep the signing key out of shell arguments and browser assets.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
if (!existsSync(".env.local")) {
  const key = randomBytes(12).toString("hex"),
    secret = randomBytes(32).toString("hex");
  writeFileSync(
    ".env.local",
    `LIVEKIT_URL=ws://127.0.0.1:7880\nLIVEKIT_API_KEY=${key}\nLIVEKIT_API_SECRET=${secret}\n`,
    { flag: "wx", mode: 0o600 },
  );
  Object.assign(process.env, {
    LIVEKIT_API_KEY: key,
    LIVEKIT_API_SECRET: secret,
    LIVEKIT_URL: "ws://127.0.0.1:7880",
  });
}
const {
  LIVEKIT_URL: url,
  LIVEKIT_API_KEY: key,
  LIVEKIT_API_SECRET: secret,
} = process.env;
if (url !== "ws://127.0.0.1:7880" || !key || !secret)
  throw Error("Expected local LiveKit configuration");
const proc = Bun.spawn(
  [
    "livekit-server",
    "--bind",
    "127.0.0.1",
    "--node-ip",
    "127.0.0.1",
    "--udp-port",
    "7882",
  ],
  {
    env: { ...process.env, LIVEKIT_KEYS: key + ": " + secret },
    stdout: "inherit",
    stderr: "inherit",
  },
);
process.on("SIGTERM", () => proc.kill());
process.exit(await proc.exited);
