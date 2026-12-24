// With only bot wolves nobody may receive the GM's private night voice, even after the GM reloads.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { closeRunoff } from "./close-runoff.mjs";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--disable-webgl",
    "--mute-audio",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).click();
async function open() {
  const context = await browser.newContext();
  const p = await context.newPage();
  await p.addInitScript(() => {
    window.peers = [];
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
      constructor(...args) {
        super(...args);
        window.peers.push(this);
      }
    };
  });
  p.setDefaultTimeout(14000);
  await p.goto(process.env.ORIGIN || "http://127.0.0.1:3240/");
  await p.locator("b.on").waitFor();
  return p;
}
/** Voices arriving over the network, whether or not the page plays them. */
const voices = (p) =>
  p.evaluate(async () => {
    const received = async () => {
      const bytes = new Map();
      for (const [i, pc] of window.peers.entries())
        for (const r of (await pc.getStats()).values())
          if (r.type === "inbound-rtp" && r.kind === "audio")
            bytes.set(i + r.id, r.bytesReceived);
      return bytes;
    };
    const before = await received();
    await new Promise((done) => setTimeout(done, 1500));
    const after = await received();
    return [...after].filter(([id, n]) => n > (before.get(id) ?? 0)).length;
  });
async function nightWithBotWolves() {
  const gm = await open();
  const guest = await open();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  await click(guest, "เข้าร่วมห้อง");
  await guest.locator("input").first().fill("Guest");
  await guest.locator("input").last().fill(code);
  await click(guest, "เข้าห้อง");
  await click(guest, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await click(gm, "เริ่มช่วงกลางวัน");
  await guest.locator(".room.day").waitFor();
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await guest.locator(".room.vote").waitFor();
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await closeRunoff(gm);
  await guest.locator(".room.night").waitFor();
  if (!(await guest.locator(".self .seatRole.wolf").count())) return { gm, guest };
  await gm.context().close();
  await guest.context().close();
}
try {
  let table;
  // A guest is dealt a wolf one time in four; deal again until the wolves are all bots.
  for (let i = 0; i < 4 && !table; i++) table = await nightWithBotWolves();
  assert.ok(table, "the guest was a wolf in every deal");
  const { gm, guest } = table;
  await gm.reload();
  await gm.locator(".room.night").waitFor();
  const resume = gm.getByRole("button", { name: "เล่นต่อ" });
  await resume.click({ timeout: 3000 }).catch(() => {});
  const mic = gm.locator(".mediaControls button").first();
  await mic.click();
  await gm.locator(".mediaControls button.active").waitFor();
  await gm.waitForTimeout(2500);
  assert.equal(await voices(guest), 0, "private voice reached a non-wolf");
  await click(gm, "ประกาศให้ทุกคนได้ยิน");
  await gm.waitForTimeout(2500);
  assert.equal(await voices(guest), 1, "announcement did not reach the table");
  console.log("PASS GM private voice reaches nobody when every wolf is a bot");
} finally {
  await browser.close();
}
