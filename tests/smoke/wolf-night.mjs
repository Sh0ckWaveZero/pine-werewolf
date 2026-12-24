import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--disable-webgl",
    "--mute-audio",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  async function open() {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await p.addInitScript(() => {
      window.playbacks = new Set();
      window.peers = [];
      const Peer = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Peer {
        constructor(...args) {
          super(...args);
          window.peers.push(this);
        }
      };
      const originalPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (this.tagName === "AUDIO") window.playbacks.add(this);
        return originalPlay.call(this);
      };
      window.sounds = [];
      for (const type of [OscillatorNode, AudioBufferSourceNode]) {
        const start = type.prototype.start;
        type.prototype.start = function (...args) {
          window.sounds.push(type.name);
          return start.apply(this, args);
        };
      }
    });
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto(process.env.ORIGIN || "http://127.0.0.1:3240/");
    await p.locator("b.on").waitFor();
    return p;
  }
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const gm = await open();
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("GM");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  const players = await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      const p = await open();
      await click(p, "เข้าร่วมห้อง");
      await p
        .locator("input")
        .first()
        .fill("Seat " + (i + 1));
      await p.locator("input").last().fill(code);
      await click(p, "เข้าห้อง");
      await click(p, "พร้อมเล่น");
      return p;
    }),
  );
  await click(gm, "เริ่มเกม");
  await click(gm, "ข้ามบทนำ");
  await gm.locator(".dealThumb").first().waitFor();
  assert.equal(await gm.locator(".dealThumb").count(), 8);
  await gm.screenshot({ path: "/tmp/gm-role-list.png" });
  await gm.getByRole("button", { name: "เริ่มช่วงกลางวัน", exact: true }).click();
  await Promise.all(players.map((p) => p.locator(".room.day").waitFor()));
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(players.map((p) => p.locator(".room.vote").waitFor()));
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(players.map((p) => p.locator(".room.night").waitFor()));
  // Nobody voted, so the tie verdict card pops up for players; close it.
  for (const p of players)
    await p.locator("dialog.verdictDialog[open] .verdictClose").click({ timeout: 4000 }).catch(() => {});
  const wolves = [],
    others = [];
  for (const p of players)
    ((await p.locator(".self .seatRole.wolf").count()) ? wolves : others).push(
      p,
    );
  console.log("wolves", wolves.length);
  assert.equal(wolves.length, 2);
  for (const p of wolves) {
    await p.getByRole("button", { name: /เปิดแชต/ }).click();
    const input = p.locator("aside form input");
    await input.fill("pack only");
    await input.press("Enter");
    await p.getByRole("button", { name: "ปิดแชต", exact: true }).click();
    await p.locator(".mediaControls button").first().click();
  }
  await Promise.all(
    wolves.map((p) =>
      p.locator(".chatRow.secret").nth(1).waitFor({ state: "attached" }),
    ),
  );
  await gm.waitForTimeout(3500);
  for (const p of [...wolves, gm, ...others]) {
    const badge = p.locator(".mobileChatToggle .unreadBadge");
    if (wolves.includes(p)) {
      const index = wolves.indexOf(p);
      if (index === 0) await badge.getByText("1", { exact: true }).waitFor();
      else assert.equal(await badge.count(), 0);
    } else if (p === gm) {
      await badge.getByText("2", { exact: true }).waitFor();
    } else {
      assert.equal(await badge.count(), 0);
    }
    const playing = await p.evaluate(() =>
      [...window.playbacks]
        .filter((a) => a.srcObject && !a.paused && !a.muted)
        .map((a) => a.currentTime),
    );
    console.log("playback", playing);
    assert.equal(playing.length, p === gm ? 2 : wolves.includes(p) ? 1 : 0);
    assert.ok(playing.every((t) => t > 0));
    assert.equal(
      await p.locator(".chatRow.secret").count(),
      others.includes(p) ? 0 : 2,
    );
  }
  console.log("PASS wolf-only voice and chat with GM");

  // The GM's mic starts wolves-only, opens to the table on request, and closes again.
  // Counts audio arriving over the network, so hiding it in the page is not enough to pass.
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
  async function expectVoices(label, wolfCount, otherCount) {
    await gm.waitForTimeout(2500);
    const heard = {
      wolves: await Promise.all(wolves.map(voices)),
      others: await Promise.all(others.map(voices)),
    };
    console.log(label, JSON.stringify(heard));
    assert.ok(heard.wolves.every((n) => n === wolfCount), label);
    assert.ok(heard.others.every((n) => n === otherCount), label);
  }
  await gm.locator(".mediaControls button").first().click();
  await expectVoices("gm private", 2, 0);
  await gm.screenshot({ path: "/tmp/gm-voice-private.png" });
  await click(gm, "ประกาศให้ทุกคนได้ยิน");
  await expectVoices("gm public", 2, 1);
  await gm.screenshot({ path: "/tmp/gm-voice-public.png" });
  await click(gm, "กลับไปคุยเฉพาะหมาป่า");
  await expectVoices("gm private again", 2, 0);
  console.log("PASS GM night voice reaches the wolves only until opened");
} finally {
  await browser.close();
}
