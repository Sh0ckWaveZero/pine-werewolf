import { and, count, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { levelFor, matchXP } from "../shared/levels";
import * as schema from "./schema";

const { account, results, user } = schema;

/** A signed-in player as a seat remembers them, so a running game never waits for the database. */
export type Member = { id: string; discord: string; name: string; level: number; xp?: number; image?: string };
export type MatchResult = { match: string; ended: number; players: { member: string; won: boolean }[] };

/** Accounts and finished games in PostgreSQL. Rooms stay in SQLite and keep working while this is away. */
export class Members {
  readonly db;
  private readonly pool: Pool;
  /** The schema is up to date and signing in can work. */
  ready = false;
  private closed = false;

  constructor(url: string) {
    this.pool = new Pool({ connectionString: url, connectionTimeoutMillis: 3000, statement_timeout: 5000 });
    // An idle connection the database drops would otherwise take the whole server down.
    this.pool.on("error", () => {});
    this.db = drizzle(this.pool, { schema });
  }

  /** Applies the checked-in migrations, and keeps trying while the database is not up yet. */
  async start(log: (event: string, fields?: Record<string, string | number>) => void) {
    for (let failures = 0; !this.closed; failures++) {
      try {
        await migrate(this.db, { migrationsFolder: "./drizzle" });
        this.ready = true;
        log("members.ready");
        return;
      } catch (error) {
        const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
        if (!failures) log("members.unavailable", { reason: String((cause as { code?: unknown }).code ?? "unknown") });
        await Bun.sleep(5000);
      }
    }
  }

  async profile(id: string) {
    const [row] = await this.db
      .select({
        name: user.name,
        image: user.image,
        discord: account.accountId,
        xp: sql<number>`coalesce(sum(${results.xp}), 0)::int`,
        games: count(results.match),
        wins: sql<number>`(count(*) filter (where ${results.won}))::int`,
      })
      .from(user)
      .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "discord")))
      .leftJoin(results, eq(results.member, user.id))
      .where(eq(user.id, id))
      .groupBy(user.id, account.id);
    return row;
  }

  async member(id: string): Promise<Member | undefined> {
    const row = await this.profile(id);
    return row && { id, discord: row.discord, name: row.name, level: levelFor(row.xp), xp: row.xp, image: row.image ?? undefined };
  }

  /** Safe to repeat: a member earns XP from a match once. */
  async record({ match, ended, players }: MatchResult) {
    if (!players.length) return;
    // An account deleted since the game must not keep everyone else's result from being written.
    const known = new Set(
      (await this.db.select({ id: user.id }).from(user).where(inArray(user.id, players.map((p) => p.member)))).map((u) => u.id),
    );
    const rows = players
      .filter((p) => known.has(p.member))
      .map((p) => ({ match, member: p.member, won: p.won, xp: matchXP(p.won), ended: new Date(ended) }));
    if (rows.length) await this.db.insert(results).values(rows).onConflictDoNothing();
  }

  async close() {
    this.closed = true;
    await this.pool.end();
  }
}
