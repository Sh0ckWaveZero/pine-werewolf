/**
 * Renders public/assets/og-image.jpg, the picture shown when a link is shared.
 * Needs a built app and a running server: ORIGIN=http://127.0.0.1:3210 node scripts/og-image.mjs
 * Raise the ?v= in index.html after a change, or chat apps keep showing their cached copy.
 */
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const origin = process.env.ORIGIN || "http://127.0.0.1:3210";
const roles = await readFile(new URL("../src/shared/roles.ts", import.meta.url), "utf8");
const [min, max] = ["MIN", "MAX"].map((k) => roles.match(new RegExp(`${k}_PLAYERS = (\\d+)`))[1]);
const total = roles.match(/details = \{([\s\S]*?)\n\} as const/)[1].match(/^ {2}\w+: \[/gm).length;

const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
  // The app's own page brings its fonts and stylesheet.
  await page.goto(origin);
  await page.locator("main h1").waitFor();
  await page.evaluate(
    ({ min, max, total }) => {
      document.body.innerHTML = `<style>
        body { margin: 0; overflow: hidden; background: none; }
        #og { position: fixed; inset: 0; z-index: 9; background: linear-gradient(90deg, #050b17 6%, #050b17cc 34%, #050b1700 66%), url(./forest.webp) right center / cover; }
        #og > div { position: absolute; left: 72px; top: 136px; }
        #og .mark { display: flex; align-items: center; gap: 18px; width: 345px; color: #efca87; }
        #og .mark i { flex: 1; height: 1px; background: #efca8799; }
        #og .mark img { width: 76px; height: 76px; }
        #og b.name { display: block; margin: 14px 0 0; font: 700 112px/1.2 Cinzel, serif; letter-spacing: -0.045em; background: linear-gradient(#fffef4 25%, #ebcd99); background-clip: text; color: transparent; }
        #og .thai { margin: 26px 0 0; font-size: 42px; font-weight: 600; letter-spacing: 0.06em; color: #e6ceaa; }
        #og .line { margin: 26px 0 0; font-size: 27px; color: #e5e7ef; }
        #og .line b { color: #efca87; }
      </style>
      <div id="og"><div>
        <div class="mark"><i></i>✦<img src="./assets/wolf-moon.svg" alt="">✦<i></i></div>
        <b class="name">WEREWOLF</b>
        <p class="thai">คืนหอนหลอนหมาป่า</p>
        <p class="line">เกมหาตัวหมาป่าออนไลน์ <b>${min}–${max} คน</b> · <b>${total} บทบาท</b><br>แชตและวิดีโอคอลในตัว</p>
      </div></div>`;
    },
    { min, max, total },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: "public/assets/og-image.jpg", type: "jpeg", quality: 88 });
} finally {
  await browser.close();
}
