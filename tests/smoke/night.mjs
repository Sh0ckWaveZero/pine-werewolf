/** Walks a night the way the GM does: one call at a time. `act` may choose for whoever is awake. */
export async function playNight(gm, wait, { act, stopAt } = {}) {
  while (gm.s.phase === "night" && gm.s.call !== stopAt) {
    await act?.(gm.s.call);
    const { rev } = gm.s;
    gm.send("next");
    await wait(() => gm.s.rev !== rev);
  }
}

/** The same from the GM's page. It confirms when somebody awake has not finished. */
export async function playNightPage(gm) {
  const title = gm.locator(".nightCall h2");
  await title.waitFor();
  while (await title.count()) {
    const call = await title.textContent();
    await gm.locator(".panel > .gold").click();
    const confirm = gm.getByRole("button", { name: "ยืนยัน", exact: true });
    await gm.waitForTimeout(150);
    if (await confirm.count()) await confirm.click();
    await gm.waitForFunction((old) => document.querySelector(".nightCall h2")?.textContent !== old, call);
  }
}
