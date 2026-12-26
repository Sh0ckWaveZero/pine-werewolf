import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import type { Account } from "../shared/levels";
import { botConfig } from "./discord";
import { type Member, Members } from "./members";
import * as schema from "./schema";

const env = (name: string) => process.env[name]?.trim() || undefined;
const REQUIRED = ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"];

/** Without these the game runs for guests only. `missing` is set when some are filled in and others forgotten. */
export function loginConfig() {
  const missing = REQUIRED.filter((name) => !env(name));
  if (missing.length) return { missing: missing.length < REQUIRED.length ? missing : [] };
  const url = env("BETTER_AUTH_URL")!;
  if (!URL.canParse(url) || new URL(url).origin !== url)
    throw Error("BETTER_AUTH_URL must be an origin such as https://game.example.com, without a path");
  return {
    missing: [],
    login: {
      origin: url,
      secret: env("BETTER_AUTH_SECRET")!,
      database: env("DATABASE_URL")!,
      clientId: env("DISCORD_CLIENT_ID")!,
      clientSecret: env("DISCORD_CLIENT_SECRET")!,
    },
  };
}
const warn = (reason: string) =>
  console.warn(JSON.stringify({ event: "discord.login_problem", reason: String(reason).replace(/params:.*/s, "").slice(0, 120) }));
type Login = NonNullable<ReturnType<typeof loginConfig>["login"]>;
/** The game answers under both; each has its own registered callback. */
type Base = "/" | "/werewolf/";

function betterAuthAt(base: Base, login: Login, members: Members) {
  return betterAuth({
    baseURL: login.origin,
    basePath: base + "api/auth",
    secret: login.secret,
    database: drizzleAdapter(members.db, { provider: "pg", schema }),
    socialProviders: {
      discord: {
        clientId: login.clientId,
        clientSecret: login.clientSecret,
        redirectURI: login.origin + base + "discord/callback",
        disableDefaultScope: true,
        scope: ["identify"],
        // Otherwise Discord signs the last person straight back in, with no chance to switch accounts after signing out.
        prompt: "consent",
        overrideUserInfoOnSignIn: true,
        // Better Auth needs an address, but the game has no use for a real one and never asks for it.
        mapProfileToUser: (profile) => ({ email: profile.id + "@discord.invalid", emailVerified: false }),
      },
    },
    session: { expiresIn: 30 * 86400 },
    account: { encryptOAuthTokens: true },
    advanced: { cookiePrefix: "werewolf", ipAddress: { disableIpTracking: true } },
    onAPIError: { errorURL: login.origin + base + "?discord=failed", throw: true },
    // Only the message, and `throw` above for the rest: the details can carry a failed query with its session token.
    logger: { level: "warn", log: (_level, message) => warn(message) },
    telemetry: { enabled: false },
  });
}

/** Signing in with Discord through Better Auth, behind the few addresses the game uses. */
export class Auth {
  private readonly at: Record<Base, ReturnType<typeof betterAuthAt>>;
  constructor(
    private readonly login: Login,
    private readonly members: Members,
  ) {
    this.at = { "/": betterAuthAt("/", login, members), "/werewolf/": betterAuthAt("/werewolf/", login, members) };
  }

  /** Who is signed in on this browser. A database that is away makes them a guest, never an error. */
  async identify(headers: Headers): Promise<Member | undefined> {
    if (!this.members.ready || !headers.get("cookie")?.includes("werewolf.session_token")) return undefined;
    try {
      const current = await this.at["/"].api.getSession({ headers });
      return current ? await this.members.member(current.user.id) : undefined;
    } catch {
      return undefined;
    }
  }

  /** `discord/login`, `discord/callback`, `discord/me` and `discord/logout`. */
  async route(req: Request, path: string, base: Base, signedOut: (member: string) => void): Promise<Response> {
    const auth = this.at[base], url = new URL(req.url);
    const home = this.login.origin + base;
    const redirect = (location: string, from?: Headers) => {
      const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
      for (const cookie of from?.getSetCookie() ?? []) headers.append("Set-Cookie", cookie);
      return new Response(null, { status: 302, headers });
    };

    if (path === "/discord/me" && req.method === "GET") {
      const member = await this.identify(req.headers);
      const profile = member && (await this.members.profile(member.id).catch(() => undefined));
      return account({
        login: this.members.ready,
        microphones: !!botConfig(),
        me: profile && { name: profile.name, image: profile.image ?? undefined, xp: profile.xp, games: profile.games, wins: profile.wins },
      });
    }
    if (path === "/discord/login" && req.method === "GET") {
      // The room rides along so a phone that comes back in a new tab still lands on the invite.
      const room = url.searchParams.get("room") ?? "";
      const back = home + (/^[A-Z0-9]{6}$/.test(room) ? "?room=" + room : "");
      try {
        const { response, headers } = await auth.api.signInSocial({
          body: {
            provider: "discord",
            callbackURL: back,
            errorCallbackURL: back + (back === home ? "?" : "&") + "discord=failed",
            disableRedirect: true,
          },
          headers: req.headers,
          returnHeaders: true,
        });
        if (response.url) return redirect(response.url, headers);
      } catch {
        warn("could not start signing in");
      }
      return redirect(home + "?discord=failed");
    }
    if (path === "/discord/callback" && req.method === "GET") {
      try {
        const answer = await auth.handler(
          new Request(home + "api/auth/callback/discord" + url.search, { headers: req.headers }),
        );
        if (answer.status < 400) return answer;
      } catch {
        warn("sign-in failed halfway");
      }
      // Discord or the database went away: send the player back to the game, not to a blank page.
      return redirect(home + "?discord=failed");
    }
    if (path === "/discord/logout" && req.method === "POST") {
      if (req.headers.get("origin") !== this.login.origin) return new Response("Forbidden", { status: 403 });
      const member = await this.identify(req.headers);
      try {
        const { headers } = await auth.api.signOut({ headers: req.headers, returnHeaders: true });
        if (member) signedOut(member.id);
        return account({ login: true }, headers);
      } catch {
        return new Response("Try again", { status: 503 });
      }
    }
    return new Response("Not found", { status: 404 });
  }
}

export function account(body: Account, from?: Headers) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const cookie of from?.getSetCookie() ?? []) headers.append("Set-Cookie", cookie);
  return Response.json(body, { headers });
}
