// Preloaded into the server by discord-mic.mjs: Discord without Discord. The login code is the user id.
const real = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = decodeURIComponent(String(input));
  if (!url.startsWith("https://discord.com/")) return real(input as string, init);
  if (url.endsWith("/oauth2/token"))
    return Response.json({ access_token: new URLSearchParams(String(init.body)).get("code"), token_type: "Bearer", scope: "identify" });
  if (url.endsWith("/users/@me")) {
    const id = new Headers(init.headers).get("authorization")!.slice(7);
    if (id === "500") throw Error("Discord is down");
    return Response.json({ id, username: "discord-" + id, avatar: null, discriminator: "0" });
  }
  if (init.method !== "PATCH") throw Error("unexpected request to Discord: " + url);
  const user = url.split("/").pop();
  await Bun.sleep(20);
  if (user === "103") return Response.json({ code: 40032 }, { status: 400 });
  const { mute, deaf } = JSON.parse(String(init.body));
  if (mute !== deaf) throw Error("muting and deafening must go together");
  console.log("MUTE " + user + " " + mute);
  return Response.json({ mute: true });
}) as typeof fetch;
