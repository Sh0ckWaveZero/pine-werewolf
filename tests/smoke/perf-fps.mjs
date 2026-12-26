import { playNight } from "./night.mjs";
import { chromium } from "playwright-core";
const origin = process.env.ORIGIN || "http://127.0.0.1:3246";
const out = process.env.OUT || "/tmp/verdict";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wait(check, n = 3000) {
  for (let i = 0; i < n; i++) {
    if (check()) return;
    await sleep(10);
  }
  throw Error("timeout " + check);
}
function open(msg) {
  const ws = new WebSocket(origin.replace("http", "ws") + "/ws", { headers: { Origin: origin } });
  const c = { ws, send(type, f = {}) { ws.send(JSON.stringify({ type, rev: this.s?.rev, ...f })); } };
  ws.onopen = () => ws.send(JSON.stringify(msg));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === "state") c.s = m; };
  return wait(() => c.s).then(() => c);
}
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"] });
try {
  const gm = await open({ type: "create", name: "host" });
  const players = [];
  for (let i = 1; i <= 7; i++) { const p = await open({ type: "join", name: "p" + i, code: gm.s.code }); p.send("ready"); players.push(p); }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(origin + "/");
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  await page.locator("input").first().fill("Me");
  await page.locator("input").last().fill(gm.s.code);
  await page.getByRole("button", { name: "เข้าห้อง", exact: true }).click();
  await page.getByRole("button", { name: "พร้อมเล่น", exact: true }).click();
  await wait(() => gm.s.people.slice(1).filter((a) => a.ready).length === 8);
  gm.send("start");
  await wait(() => gm.s.phase === "intro");
  gm.send("skipIntro");
  await wait(() => gm.s.phase === "deal");
  await Bun.sleep(9100);
  for (const p of players) p.send("flip");
  await page.getByRole("button", { name: "แตะเพื่อพลิกการ์ด", exact: true }).click();
  await wait(() => gm.s.people.filter((a) => a.opened).length === 8);
  for (const p of players) p.send("ack");
  await page.getByRole("button", { name: "รับทราบ", exact: true }).click();
  await wait(() => gm.s.phase === "day");
  const adv = async (ph) => { gm.send("next"); await wait(() => gm.s.phase === ph); };
  await adv("vote");
  await adv("night");
  await page.locator("dialog.verdictDialog[open] .verdictClose").click();
  await page.locator("dialog.verdictDialog[open]").waitFor({ state: "detached" });
  await playNight(gm, wait);
  await page.locator("dialog.verdictDialog[open]").waitFor();
  await page.locator(".verdictBack").click();
  await page.getByRole("button", { name: /^รับทราบ/ }).click();
  await adv("day");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);
  const sample = (ms) => page.evaluate((ms) => new Promise((res) => {
    let n = 0, long = 0, last = performance.now(); const t0 = last;
    const f = (t) => { n++; if (t - last > 50) long++; last = t; if (t - t0 < ms) requestAnimationFrame(f); else res({ fps: +(n / ((t - t0) / 1000)).toFixed(1), long }); };
    requestAnimationFrame(f);
  }), ms);
  const r = [];
  for (let i = 0; i < 3; i++) r.push(await sample(3000));
  console.log("DESKTOP-ish 390x844 fps", JSON.stringify(r));
  await page.setViewportSize({ width: 1360, height: 820 });
  await page.waitForTimeout(1500);
  const r2 = [];
  for (let i = 0; i < 3; i++) r2.push(await sample(3000));
  console.log("1360x820 fps", JSON.stringify(r2)); await page.screenshot({ path: out + "-fire.png" });
} catch (e) { console.error("ERR", e.message.split("\n")[0]); process.exitCode = 1; } finally { await browser.close(); process.exit(); }
