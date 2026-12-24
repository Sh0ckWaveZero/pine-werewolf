/** Bots vote at random and may tie. If that opened a second ballot, the GM closes it too. */
export async function closeRunoff(gm) {
  const runoff = gm.locator(".phaseName", { hasText: "โหวตใหม่" });
  const over = gm.locator(".room.night, .room.end");
  await runoff.or(over).first().waitFor();
  if (!(await runoff.count())) return;
  for (const name of ["เปิดผลโหวต", "ยืนยัน"])
    await gm.getByRole("button", { name, exact: true }).click();
  await over.waitFor();
}
