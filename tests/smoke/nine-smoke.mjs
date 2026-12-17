import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RoomServiceClient } from "livekit-server-sdk";
let mediaRoom;
const api = process.env.LIVEKIT_URL
  ? new RoomServiceClient(
      process.env.LIVEKIT_URL.replace(/^ws/, "http"),
      process.env.LIVEKIT_API_KEY,
      process.env.LIVEKIT_API_SECRET,
    )
  : null;
async function verifySFU(publishers) {
  if (!api) return;
  if (!mediaRoom) throw Error("Missing LiveKit room in test ticket");
  for (let i = 0; i < 30; i++) {
    const members = await api.listParticipants(mediaRoom);
    if (
      members.length === 9 &&
      members.every(
        (m) =>
          m.permission.canSubscribe &&
          !m.permission.canPublishData &&
          m.tracks.length === (m.permission.canPublish ? 2 : 0),
      ) &&
      members.filter((m) => m.permission.canPublish).length === publishers
    ) {
      console.log(
        "PASS LiveKit server:",
        publishers,
        "publishers and",
        publishers * 2,
        "tracks",
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw Error("LiveKit server permissions or track count did not match");
}
const origin = (process.env.ORIGIN || "http://127.0.0.1:3210").replace(
  /\/+$/,
  "",
);
const names = ["มะลิ", "ข้าวฟ่าง", "ต้น", "ฟ้า", "นนท์", "แพร", "ภู", "ดาว"];
const contexts = [];
const clients = [];
const diagnostics = [];
const audioFixture = join(tmpdir(), `werewolf-nine-smoke-${process.pid}.wav`);
let browser;

function toneWav() {
  const sampleRate = 48_000;
  const seconds = 4;
  const samples = sampleRate * seconds;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const value = Math.round(
      Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 9000,
    );
    wav.writeInt16LE(value, 44 + i * 2);
  }
  return wav;
}

function reportError(error) {
  return error instanceof Error ? error.stack || error.message : String(error);
}

async function openPage(name) {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 800 },
  });
  contexts.push(context);
  await context.grantPermissions(["camera", "microphone"], { origin });
  await context.addInitScript(() => {
    window.__nineSmokePeerConnections = [];
    const NativePeerConnection = window.RTCPeerConnection;
    function TrackedPeerConnection(...args) {
      const pc = new NativePeerConnection(...args);
      window.__nineSmokePeerConnections.push(pc);
      return pc;
    }
    TrackedPeerConnection.prototype = NativePeerConnection.prototype;
    Object.setPrototypeOf(TrackedPeerConnection, NativePeerConnection);
    Object.defineProperty(window, "RTCPeerConnection", {
      configurable: true,
      writable: true,
      value: TrackedPeerConnection,
    });

    // The game scene is decorative; skip its WebGL renderer during this SFU test.
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      if (
        type === "webgl" ||
        type === "webgl2" ||
        type === "experimental-webgl"
      )
        return null;
      return getContext.call(this, type, ...args);
    };

    window.__nineSmokeMediaReport = async () => {
      const pcs = window.__nineSmokePeerConnections;
      const peers = await Promise.all(
        pcs.map(async (pc) => {
          let stats = [];
          try {
            stats = [...(await pc.getStats()).values()].filter(
              (s) => s.isRemote !== true,
            );
          } catch {}
          const sum = (type, kind, field) =>
            stats
              .filter(
                (s) =>
                  s.type === type &&
                  (s.kind || s.mediaType) === kind &&
                  !s.isRemote,
              )
              .reduce((total, s) => total + (Number(s[field]) || 0), 0);
          const media = (type, kind) => ({
            bytes: sum(
              type,
              kind,
              type === "inbound-rtp" ? "bytesReceived" : "bytesSent",
            ),
            packets: sum(
              type,
              kind,
              type === "inbound-rtp" ? "packetsReceived" : "packetsSent",
            ),
            frames: sum(
              type,
              kind,
              type === "inbound-rtp" ? "framesDecoded" : "framesEncoded",
            ),
            samples: sum(type, kind, "totalSamplesReceived"),
            energy: sum(type, kind, "totalAudioEnergy"),
          });
          return {
            connection: pc.connectionState,
            receiving: stats
              .filter(
                (s) =>
                  s.type === "inbound-rtp" &&
                  s.bytesReceived > 0 &&
                  ((s.kind === "audio" && s.totalAudioEnergy > 0) ||
                    (s.kind === "video" && s.framesDecoded > 0)),
              )
              .map((s) => s.trackIdentifier),
            ice: pc.iceConnectionState,
            inbound: {
              audio: media("inbound-rtp", "audio"),
              video: media("inbound-rtp", "video"),
            },
            outbound: {
              audio: media("outbound-rtp", "audio"),
              video: media("outbound-rtp", "video"),
            },
          };
        }),
      );
      return { peerCount: pcs.length, peers };
    };
  });

  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) =>
    diagnostics.push(`${name} pageerror: ${error.message}`),
  );
  page.on("console", (message) => {
    if (message.type() === "error")
      diagnostics.push(
        `${name} console: ${message.text().replace(/eyJ[\w.-]+/g, "[redacted]")}`,
      );
  });
  page.on("requestfailed", (request) =>
    diagnostics.push(
      `${name} request failed: ${request.url().split("?")[0]} (${request.failure()?.errorText || "unknown"})`,
    ),
  );
  if (name === "Game Master")
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        if (typeof payload !== "string" || !payload.includes('"ticket"'))
          return;
        const msg = JSON.parse(payload);
        if (msg.type === "ticket")
          mediaRoom = JSON.parse(
            Buffer.from(msg.token.split(".")[1], "base64url"),
          ).video.room;
      }),
    );
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("b.on", { timeout: 20_000 });
  clients.push({ name, page, context });
  return page;
}

const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();

async function inspect(client) {
  try {
    return await client.page.evaluate(async () => {
      const ownVideo =
        document.querySelector(".seat.self video") ||
        document.querySelector(".host video");
      const remotes = [...document.querySelectorAll(".seat video, .host video")]
        .filter((video) => video.dataset.remote === "yes")
        .map((video) => ({
          width: video.videoWidth,
          height: video.videoHeight,
          readyState: video.readyState,
          decodedFrames:
            video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0,
          tracks: video.srcObject?.getTracks().map((track) => ({
            kind: track.kind,
            state: track.readyState,
            muted: track.muted,
          })),
        }));
      return {
        room: document.querySelector(".room")?.className,
        toast: document.querySelector(".toast")?.textContent,
        ownTracks: ownVideo?.srcObject?.getTracks().map((track) => ({
          kind: track.kind,
          state: track.readyState,
        })),
        remoteVideoCount: remotes.length,
        remotes,
        media: await window.__nineSmokeMediaReport?.(),
      };
    });
  } catch (error) {
    return { inspectError: String(error) };
  }
}

async function waitForMediaFlow(phase) {
  const results = await Promise.allSettled(
    clients.map(({ page }) =>
      page.waitForFunction(
        async (expectedPeers) => {
          const report = await window.__nineSmokeMediaReport?.();
          if (!report) return false;
          const peers = report.peers.filter(
            (p) => p.connection === "connected",
          );
          const ids = new Set(peers.flatMap((p) => p.receiving));
          const videos = Array.from(
            document.querySelectorAll(".seat video,.host video"),
          ).filter((v) => v.dataset.remote === "yes");
          return (
            peers.some(
              (p) => p.outbound.audio.bytes > 0 && p.outbound.video.frames > 0,
            ) &&
            videos.length === expectedPeers &&
            videos.every(
              (v) =>
                v.style.opacity === "1" &&
                v.videoWidth > 0 &&
                v.srcObject?.getTracks().length === 2 &&
                v.srcObject
                  .getTracks()
                  .every(
                    (t) => t.readyState === "live" && !t.muted && ids.has(t.id),
                  ),
            )
          );
        },
        8,
        { timeout: 40_000, polling: 500 },
      ),
    ),
  );
  const failed = results
    .map((result, index) => ({ result, client: clients[index] }))
    .filter(({ result }) => result.status === "rejected");
  if (failed.length) {
    const detail = await Promise.all(
      failed.map(
        async ({ client, result }) =>
          `${client.name}: ${reportError(result.reason)}\n${JSON.stringify(await inspect(client))}`,
      ),
    );
    throw new Error(
      `Timed out waiting for ${phase} media flow:\n${detail.join("\n")}`,
    );
  }

  for (const client of clients) {
    const report = await inspect(client);
    const peerCount = report.media?.peerCount ?? 0;
    console.log(
      `PASS ${client.name}: ${phase}, 8 remote streams with video frames and audio energy via ${peerCount} RTC connections`,
    );
  }
}

try {
  await writeFile(audioFixture, toneWav());
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${audioFixture}`,
      "--disable-webgl",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
    ],
  });

  const gm = await openPage("Game Master");
  await click(gm, "สร้างห้อง");
  await gm.locator("input").first().fill("ผู้คุมเกม");
  await click(gm, "สร้างห้องเป็น Game Master");
  await gm.waitForSelector(".room.lobby");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  if (!code) throw new Error("Could not read the new room code.");

  const players = [];
  for (const name of names) {
    const page = await openPage(name);
    await click(page, "เข้าร่วมห้อง");
    await page.locator("input").first().fill(name);
    await page.locator("input").last().fill(code);
    await click(page, "เข้าห้อง");
    await page.waitForSelector(".room.lobby");
    await click(page, "พร้อมเล่น");
    await page
      .getByRole("button", { name: "ยกเลิกพร้อม", exact: true })
      .waitFor();
    players.push(page);
  }

  await Promise.all(
    clients.map(({ page }) =>
      page.waitForFunction(
        () => document.querySelectorAll(".seat").length === 8,
        null,
        { timeout: 20_000 },
      ),
    ),
  );
  await Promise.all(
    clients.map(async ({ page }) => {
      await click(page, "กล้อง");
      await click(page, "ไมค์");
      await page.waitForFunction(
        () => document.querySelectorAll(".controls button.active").length === 2,
        null,
        { timeout: 30_000 },
      );
    }),
  );
  console.log(`Waiting for LiveKit media at ${origin}...`);
  await waitForMediaFlow("lobby");
  await verifySFU(9);

  await click(gm, "เริ่มเกม");
  await gm.getByRole("button", { name: "เริ่มช่วงกลางวัน" }).click({ timeout: 24000 });
  // Opening day and vote. Nobody votes, so nobody is exiled and night 1 follows.
  await Promise.all(
    clients.map(({ page }) =>
      page.waitForSelector(".room.day", { timeout: 20_000 }),
    ),
  );
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(
    clients.map(({ page }) =>
      page.waitForSelector(".room.vote", { timeout: 20_000 }),
    ),
  );
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await Promise.all(
    clients.map(({ page }) =>
      page.waitForSelector(".room.night", { timeout: 20_000 }),
    ),
  );
  for (const page of players)
    await page
      .locator("dialog.verdictDialog[open] .verdictClose")
      .click({ timeout: 4000 })
      .catch(() => {});
  // Villagers, seer and doctor lose their media at night. Wolves keep the right to use it among themselves.
  const wolfPages = [];
  const otherPages = [];
  for (const page of players) {
    await page.locator(".phaseGuide strong").waitFor({ timeout: 20_000 });
    // Night 1 is the introduction night, so every guide reads the same: tell wolves apart by their own seat.
    const isWolf = (await page.locator(".self .seatRole.wolf").count()) > 0;
    (isWolf ? wolfPages : otherPages).push(page);
  }
  assert.equal(wolfPages.length, 2, "two wolves expected");
  await Promise.all(
    otherPages.map((page) =>
      page.waitForFunction(
        () => {
          const own = document.querySelector(".seat.self video");
          const controls = [
            ...document.querySelectorAll(".controls button"),
          ].filter((button) =>
            ["ไมค์", "กล้อง"].some((label) => button.textContent.includes(label)),
          );
          return (
            (own?.srcObject?.getTracks().length ?? 0) === 0 &&
            controls.length === 2 &&
            controls.every((button) => button.disabled)
          );
        },
        null,
        { timeout: 20_000 },
      ),
    ),
  );
  await Promise.all(
    wolfPages.map(async (page) => {
      await page.waitForFunction(
        () => {
          const controls = [
            ...document.querySelectorAll(".controls button"),
          ].filter((button) =>
            ["ไมค์", "กล้อง"].some((label) => button.textContent.includes(label)),
          );
          return controls.length === 2 && controls.every((button) => !button.disabled);
        },
        null,
        { timeout: 20_000 },
      );
      await click(page, "กล้อง");
      await click(page, "ไมค์");
      await page.waitForFunction(
        () => document.querySelectorAll(".controls button.active").length === 2,
        null,
        { timeout: 30_000 },
      );
    }),
  );
  // Live tracks each page receives from other people: the GM for everyone, plus the other wolf for a wolf.
  const liveRemotes = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll(".seat video, .host video")].filter(
        (v) =>
          v.dataset.remote === "yes" &&
          v.srcObject?.getTracks().some((t) => t.readyState === "live" && !t.muted),
      ).length,
    );
  await Promise.all(
    wolfPages.map((page) =>
      page.waitForFunction(
        () =>
          [...document.querySelectorAll(".seat video, .host video")].filter(
            (v) =>
              v.dataset.remote === "yes" &&
              v.srcObject?.getTracks().some((t) => t.readyState === "live" && !t.muted),
          ).length === 2,
        null,
        { timeout: 40_000 },
      ),
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 4000));
  for (const page of otherPages)
    assert.equal(await liveRemotes(page), 1, "non-wolf hears only the GM at night");
  for (const page of wolfPages)
    assert.equal(await liveRemotes(page), 2, "wolf hears the GM and the other wolf");
  assert.equal(await liveRemotes(gm), 2, "GM hears both wolves");
  // The fake mic plays a tone, so wolves and the GM see a speaking wolf seat. Other players must see no speaking seat (the GM tile may glow), or a wolf would be exposed.
  const speakingSeats = (page) =>
    page.evaluate(
      () => document.querySelectorAll(".seat.speaking").length,
    );
  for (const page of [...wolfPages, gm])
    await page.waitForFunction(
      () => document.querySelectorAll(".seat.speaking").length > 0,
      null,
      { timeout: 15_000 },
    );
  for (const page of otherPages)
    assert.equal(await speakingSeats(page), 0, "non-wolf never sees a wolf speaking at night");
  await gm.waitForFunction(
    () => {
      const own = document.querySelector(".host video");
      const controls = [
        ...document.querySelectorAll(".controls button"),
      ].filter((button) =>
        ["ไมค์", "กล้อง"].some((label) => button.textContent.includes(label)),
      );
      return (
        own?.srcObject?.getTracks().length === 2 &&
        controls.length === 2 &&
        controls.every((button) => !button.disabled)
      );
    },
    null,
    { timeout: 20_000 },
  );
  console.log(
    "PASS night: only wolves keep media, and only wolves and the GM receive it",
  );

  // Night: the GM and the two wolves may publish.
  await verifySFU(3);
  await click(gm, "ประกาศผล");
  await click(gm, "ยืนยัน");
  await Promise.all(
    clients.map(({ page }) => page.waitForSelector(".room.dawn")),
  );
  // The GM gets no pop-up card, only a highlighted replay button.
  await gm.locator(".verdictReplay.fresh").waitFor();
  await click(gm, "เริ่มพูดคุย");
  await click(gm, "ยืนยัน");
  await Promise.all(
    clients.map(({ page }) => page.waitForSelector(".room.day")),
  );
  await Promise.all(
    players.map(async (page) => {
      await page.waitForFunction(() => {
        const controls = [
          ...document.querySelectorAll(".controls button"),
        ].filter((button) =>
          ["ไมค์", "กล้อง"].some((label) => button.textContent.includes(label)),
        );
        return (
          controls.length === 2 && controls.every((button) => !button.disabled)
        );
      });
      // Players get the dawn card as a pop-up. Close it before using the controls.
      const card = page.locator("dialog.verdictDialog[open]");
      await card.waitFor({ timeout: 10_000 }).catch(() => {});
      await card.locator(".verdictClose").click({ timeout: 5000 }).catch(() => {});
      await click(page, "กล้อง");
      await click(page, "ไมค์");
      await page.waitForFunction(
        () => document.querySelectorAll(".controls button.active").length === 2,
        null,
        { timeout: 30_000 },
      );
    }),
  );
  console.log("Waiting for media to recover during day...");
  await waitForMediaFlow("day recovery");
  await verifySFU(9);
  console.log("PASS: nine-context WebRTC smoke completed");
} catch (error) {
  const pageReports = await Promise.all(
    clients.map(
      async (client) =>
        `${client.name}: ${JSON.stringify(await inspect(client))}`,
    ),
  );
  console.error(
    `nine-smoke failed\n${reportError(error)}\n\nBrowser diagnostics:\n${diagnostics.join("\n") || "(none)"}\n\nPage reports:\n${pageReports.join("\n")}`,
  );
  throw error;
} finally {
  await Promise.allSettled(contexts.map((context) => context.close()));
  await browser?.close();
  await rm(audioFixture, { force: true });
}
