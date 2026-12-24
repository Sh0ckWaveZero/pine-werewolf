import { expect, test } from "bun:test";
import { releases } from "../src/client/releases";
import { version } from "../package.json";

test("the app, package.json and the changelog agree on the newest version", async () => {
  expect(releases[0].version).toBe(version);
  const headings = [...(await Bun.file("CHANGELOG.md").text()).matchAll(/^## (\d+\.\d+\.\d+)/gm)];
  expect(headings.map((h) => h[1])).toEqual(releases.map((r) => r.version));
});
