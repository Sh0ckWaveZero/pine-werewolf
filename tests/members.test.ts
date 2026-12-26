import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { loginConfig } from "../src/server/auth";
import { Microphones } from "../src/server/discord";
import { RoomPersistence } from "../src/server/persistence";
import { levelFor, matchXP } from "../src/shared/levels";

let mock: { mockRestore(): void } | undefined;
afterEach(() => mock?.mockRestore());
function discord(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  mock = spyOn(globalThis, "fetch").mockImplementation((async (url: string, init: RequestInit) =>
    answer(String(url), init)) as unknown as typeof fetch);
}

test("25 XP a game, 50 for a win, a level every 100", () => {
  expect([matchXP(false), matchXP(true)]).toEqual([25, 50]);
  expect([0, 99, 100, 250].map(levelFor)).toEqual([1, 1, 2, 3]);
});

test("a finished game waits in the queue once, until it is acknowledged", () => {
  const store = new RoomPersistence(":memory:");
  const result = { match: "a", ended: 1, players: [{ member: "m", won: true }] };
  store.queueResult(result);
  store.queueResult(result);
  expect(store.pendingResults()).toEqual([result]);
  store.acknowledgeResult("a");
  expect(store.pendingResults()).toEqual([]);
  store.close();
});

test("sign-in needs every setting, and a half-filled one says which are missing", () => {
  const names = ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"];
  const before = names.map((name) => process.env[name]);
  try {
    for (const name of names) delete process.env[name];
    expect(loginConfig()).toEqual({ missing: [] });
    for (const name of names.slice(0, 4)) process.env[name] = "x";
    expect(loginConfig()).toEqual({ missing: ["BETTER_AUTH_URL"] });
    process.env.BETTER_AUTH_URL = "https://game.example/";
    expect(() => loginConfig()).toThrow("without a path");
    process.env.BETTER_AUTH_URL = "https://game.example";
    expect(loginConfig().login?.origin).toBe("https://game.example");
  } finally {
    names.forEach((name, i) => (before[i] === undefined ? delete process.env[name] : (process.env[name] = before[i])));
  }
});

describe("microphones", () => {
  const bot = { token: "b", server: "9" };
  test("asks Discord to mute one member and names why it could not", async () => {
    const asked: unknown[] = [];
    const codes = [0, 40032, 10007, 50013];
    discord((url, init) => {
      asked.push([url, init.method, init.body]);
      const code = codes.shift();
      return code ? Response.json({ code }, { status: code === 50013 ? 403 : 400 }) : Response.json({});
    });
    const mics = new Microphones(bot);
    expect(await mics.set("42", true)).toBeUndefined();
    expect(asked[0]).toEqual(["https://discord.com/api/v10/guilds/9/members/42", "PATCH", '{"mute":true,"deaf":true}']);
    expect(await mics.set("42", true)).toBe("notInVoice");
    expect(await mics.set("42", true)).toBe("notInServer");
    expect(await mics.set("42", true)).toBe("botRefused");
  });

  test("waits when Discord says so, and the last order wins", async () => {
    const asked: string[] = [];
    discord((url, init) => {
      asked.push(url.split("/").pop() + String(init.body));
      return asked.length === 1 ? Response.json({ retry_after: 0.05 }, { status: 429 }) : Response.json({});
    });
    const mics = new Microphones(bot);
    const orders = [mics.set("1", true), mics.set("2", true), mics.set("1", false)];
    expect(await Promise.all(orders)).toEqual([undefined, undefined, undefined]);
    expect(asked.filter((a) => a.startsWith("1")).at(-1)).toBe('1{"mute":false,"deaf":false}');
    expect(asked).toHaveLength(3);
  });
});
