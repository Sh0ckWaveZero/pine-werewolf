import { chromium } from "playwright-core";
import { closeRunoff } from "./close-runoff.mjs";
const browser = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const page = async (width, height) => {
    const p = await browser.newPage({ viewport: { width, height } });
    p.setDefaultTimeout(6000);
    p.on("pageerror", console.error);
    await p.goto(process.env.ORIGIN || "http://127.0.0.1:3210");
    await p.waitForSelector("b.on");
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const gm = await page(1360, 800);
  await gm.screenshot({ path: "/tmp/home.png" });
  const p = await page(390, 844);
  await p.screenshot({ path: "/tmp/mobile.png" });
  await click(gm, "สร้างห้อง");
  await gm.locator("input").fill("เจ้าบ้าน");
  await click(gm, "สร้างห้องเป็น Game Master");
  const code = (await gm.locator("header button").first().textContent())
    .trim()
    .split(" ")[1];
  console.log(code);
  await click(p, "เข้าร่วมห้อง");
  await p.locator("input").first().fill("มะลิ");
  await p.locator("input").last().fill(code);
  await click(p, "เข้าห้อง");
  await click(p, "พร้อมเล่น");
  await click(gm, "เติมบอตให้ครบ 8 คน");
  await click(p, "กล้อง");
  await click(p, "ไมค์");
  await gm.waitForFunction(
    () => document.querySelector(".seat video")?.videoWidth > 0,
  );
  console.log("received camera");
  await gm.waitForFunction(() =>
    document
      .querySelector(".seat video")
      ?.srcObject?.getAudioTracks()
      .some((t) => !t.muted),
  );
  console.log("received audio");
  await gm.screenshot({ path: "/tmp/lobby.png" });
  await gm.waitForFunction(
    () => document.querySelector(".seat video").style.opacity === "1",
  );
  await click(p, "กล้อง");
  await gm.waitForFunction(
    () => document.querySelector(".seat video").style.opacity === "0",
  );
  await click(p, "กล้อง");
  await gm.waitForFunction(
    () => document.querySelector(".seat video").style.opacity === "1",
  );
  await click(gm, "กล้อง");
  await p.waitForFunction(
    () => document.querySelector(".host video").videoWidth > 0,
  );
  await click(gm, "เริ่มเกม");
  await p.waitForSelector(".prologue");
  await gm.getByRole("button", { name: "ข้ามบทนำ" }).click();
  await gm.getByRole("button", { name: "เริ่มช่วงกลางวัน" }).click({ timeout: 24000 });
  await p.waitForSelector(".room.day");
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await p.waitForSelector(".room.vote");
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await closeRunoff(gm);
  await p.waitForSelector(".room.night");
  await p.waitForFunction(
    () => !document.querySelector(".self video").srcObject.getTracks().length,
  );
  await click(gm, "ประกาศผล");
  await click(gm, "ยืนยัน");
  // The GM gets no pop-up card, only a highlighted replay button.
  await gm.locator(".verdictReplay.fresh").waitFor();
  await click(gm, "เริ่มพูดคุย");
  await click(gm, "ยืนยัน");
  await click(gm, "เปิดโหวต");
  await click(gm, "ยืนยัน");
  await p.waitForSelector(".room.vote");
  await p.screenshot({ path: "/tmp/playing.png", fullPage: true });
  await click(gm, "เปิดผลโหวต");
  await click(gm, "ยืนยัน");
  await closeRunoff(gm);
  console.log("passed");
} finally {
  await browser.close();
}
