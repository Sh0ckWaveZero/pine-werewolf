import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-webgl", "--mute-audio"],
});
try {
  const errors = [];
  async function open() {
    const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    p.setDefaultTimeout(18000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto((process.env.ORIGIN || "http://127.0.0.1:3447") + "/");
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
  const player = await open();
  await click(player, "เข้าร่วมห้อง");
  await player.locator("input").first().fill("NewHost");
  await player.locator("input").last().fill(code);
  await click(player, "เข้าห้อง");
  const editor = gm.locator(".teamEditor");
  const startVisible = () => gm.locator(".gmStart").evaluate((button) => {
    const box = button.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight;
  });
  await gm.setViewportSize({ width: 1366, height: 768 });
  assert.equal(await editor.locator(".balance").isVisible(), false);
  assert.ok(await startVisible(), "start is visible without scrolling on a laptop");
  await gm.setViewportSize({ width: 375, height: 740 });
  await click(gm, "ตั้งค่าห้อง");
  await gm.locator("#gmControls:focus").waitFor();
  assert.ok(await startVisible(), "room settings takes the GM to the start button on a phone");
  await gm.setViewportSize({ width: 1440, height: 960 });
  await editor.locator("summary").click();
  await editor.locator(".balance").waitFor();
  assert.equal(await player.locator(".teamEditor").count(), 0);
  assert.equal(await gm.getByRole("tab").count(), 5);
  await click(gm, "ลด ชาวบ้าน");
  await editor.locator("summary").getByText("7/8 ใบ").waitFor();
  await editor.locator("summary").click();
  await gm.locator(".panel .formError", { hasText: "เลือกไพ่ให้ครบ 8 ใบ" }).waitFor();
  await editor.locator("summary").click();
  await gm.getByRole("tab", { name: "แวมไพร์" }).click();
  await click(gm, "เพิ่ม แวมไพร์");
  await editor.locator("summary").getByText("8/8 ใบ").waitFor();
  assert.equal(await gm.locator(".panel .formError").count(), 0);
  await gm.screenshot({ path: "/tmp/lobby28.png" });
  await click(gm, "4 ที่นั่ง");
  await gm.getByRole("combobox", { name: "ชุดบทบาท" }).click();
  await gm.getByRole("option", { name: "มนตร์ดำ" }).click();
  await gm.locator(".hostTransfer summary").click();
  await click(gm, "โอนหน้าที่ GM ให้ NewHost");
  const deck = player.getByRole("combobox", { name: "ชุดบทบาท" });
  await deck.waitFor();
  assert.equal(await deck.innerText(), "มนตร์ดำ");
  await click(gm, "พร้อมเล่น");
  await click(player, "เติมบอตให้ครบ 4 คน");
  await click(player, "เริ่มเกม");
  await click(player, "ข้ามบทนำ");
  await gm.locator(".deckBack.full").waitFor();

  await click(gm, "แตะเพื่อพลิกการ์ด");
  await gm.locator(".tarot").waitFor();
  const cards = player.locator(".dealThumb");
  assert.equal(await cards.count(), 4);
  const portraits = await gm.locator(".tarot").evaluate(async (card) => {
    const roles =
      "wolf doctor villager seer tough mayor mystic lycan witch apprentice hunter mason diseased prince idiot spellcaster cub wolfman minion tanner cursed cupid hag doppel drunk ghost vampire cult".split(
        " ",
      );
    const images = new Set();
    const cells = roles.map((role) => {
      const sample = card.cloneNode(true);
      sample.className = "tarot holoCard " + role;
      document.body.append(sample);
      const style = getComputedStyle(sample.querySelector(".portrait"));
      const url = style.backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
      if (!url) throw Error("Missing art for " + role);
      images.add(url);
      const cell = url + style.backgroundPosition;
      sample.remove();
      return cell;
    });
    await Promise.all(
      [...images].map((url) => {
        const img = new Image();
        img.src = url;
        return img.decode();
      }),
    );
    return cells;
  });
  assert.equal(new Set(portraits).size, 28);
  assert.deepEqual(errors, []);
  await gm.locator(".tarot").screenshot({ path: "/tmp/ww-card.png" });
  console.log("Moderator transfer, four seats and 28 portraits passed");
} finally {
  await browser.close();
}
