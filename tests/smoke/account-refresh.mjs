import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", args: ["--disable-webgl"] });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const profile = { login: true, me: { name: "Player", xp: 25, games: 1, wins: 0 } };
  const refresh = Promise.withResolvers();
  let reads = 0;
  let logouts = 0;
  await page.route("**/discord/me", async (route) => {
    reads++;
    if (reads === 2) await refresh.promise;
    await route.fulfill({ json: profile });
  });
  await page.route("**/discord/logout", async (route) => {
    logouts++;
    await route.fulfill({ status: 204 });
  });

  await page.goto(process.env.ORIGIN || "http://127.0.0.1:3210");
  const homeProfile = page.locator(".menu .profileCard");
  await homeProfile.waitFor();
  await Promise.all([
    page.waitForRequest("**/discord/me"),
    page.getByRole("button", { name: "สร้างห้อง", exact: true }).click(),
  ]);
  await page.locator("form .profileCard").waitFor();
  const aborted = page.waitForEvent("requestfailed", (req) => req.url().endsWith("/discord/me"));
  await page.getByRole("button", { name: "ออกจากระบบ" }).click();
  await page.locator("form .discordButton").waitFor();
  await aborted;
  refresh.resolve();
  assert.equal(logouts, 1);
  assert.equal(await homeProfile.count(), 0);
  assert.equal(await page.locator("form .profileCard").count(), 0);
  console.log("PASS signing out clears both profiles and cancels a pending refresh");
} finally {
  await browser.close();
}
