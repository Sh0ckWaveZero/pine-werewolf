import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { GameSnapshot } from "../shared/game";

import type { MatchResult, Member } from "./members";

export type SavedPlayer = {
  id: string;
  name: string;
  token: string;
  bot: boolean;
  ready: boolean;
  left?: boolean;
  /** The signed-in account behind the seat. */
  member?: Member;
  /** The account that sat down here, also when `member` no longer links it. */
  owner?: string;
  /** The owner signed out: only that account can take the seat back. */
  signedOut?: boolean;
  /** Server-muted on Discord by the GM's last order. */
  muted?: boolean;
  picture?: string;
};

export type SavedChatMessage = {
  id: number;
  from: string;
  name: string;
  text: string;
  secret: boolean;
  at: number;
};

export type RoomSnapshot = {
  version: 1;
  code: string;
  /** Seats at the table. Absent in snapshots written before seats became adjustable. */
  size?: number;
  deck?: number;
  /** Absent in rooms saved before the original rules existed. */
  rules?: import("../shared/roles").Rules;
  counts?: import("../shared/roles").Counts;
  /** The step of the role introduction, while the GM gives one. */
  tour?: number;
  introduced?: number;
  /** Which of tonight's calls is on. */
  call?: number;
  /** The game's id in the members' results, until they are written. */
  match?: string;
  phase: string;
  gm: SavedPlayer;
  players: SavedPlayer[];
  game?: GameSnapshot;
  introRemainingMs: number;
  dealRemainingMs: number;
  rev: number;
  left: number;
  remainingMs: number;
  paused: boolean;
  opened: string[];
  accepted: string[];
  locked: string[];
  chatSeq: number;
  chat: SavedChatMessage[];
  emptySince: number;
};

type StoredSnapshot = { code: string; snapshot: string };

/** Local single-process persistence. The database contains room secrets and must stay private. */
export class RoomPersistence {
  readonly path: string;
  private readonly db: Database;

  constructor(path = process.env.ROOM_DB_PATH || "./data/rooms.sqlite") {
    this.path = path === ":memory:" ? path : resolve(path);
    if (this.path !== ":memory:") {
      process.umask(0o077);
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    }
    this.db = new Database(this.path);
    this.db.exec("PRAGMA busy_timeout = 5000;");
    if (this.path !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
      this.db.exec("PRAGMA synchronous = NORMAL;");
    }
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, snapshot TEXT NOT NULL, updated_at INTEGER NOT NULL);",
    );
    this.db.exec("CREATE TABLE IF NOT EXISTS pending_results (match TEXT PRIMARY KEY, payload TEXT NOT NULL);");
    this.restrictFilePermissions();
  }

  /** A finished game waits here until the member database has it, through restarts and outages. */
  queueResult(result: MatchResult): void {
    this.db.query("INSERT OR IGNORE INTO pending_results VALUES (?, ?)").run(result.match, JSON.stringify(result));
  }
  pendingResults(): MatchResult[] {
    const rows = this.db.query("SELECT payload FROM pending_results ORDER BY rowid LIMIT 50").all() as { payload: string }[];
    return rows.map((row) => JSON.parse(row.payload));
  }
  acknowledgeResult(match: string): void {
    this.db.query("DELETE FROM pending_results WHERE match = ?").run(match);
  }

  save(snapshot: RoomSnapshot): void {
    this.db
      .query(
        "INSERT INTO rooms (code, snapshot, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at",
      )
      .run(snapshot.code, JSON.stringify(snapshot), Date.now());
  }

  /** Every readable room. A row this build cannot parse is left on disk and reported, never deleted. */
  loadAll(): RoomSnapshot[] {
    const rows = this.db
      .query("SELECT code, snapshot FROM rooms ORDER BY updated_at")
      .all() as StoredSnapshot[];
    const snapshots: RoomSnapshot[] = [];
    for (const row of rows) {
      let snapshot: RoomSnapshot;
      try {
        snapshot = JSON.parse(row.snapshot) as RoomSnapshot;
      } catch {
        console.warn(
          JSON.stringify({ event: "persistence.row_unreadable" }),
        );
        continue;
      }
      if (snapshot.version !== 1 || snapshot.code !== row.code) {
        console.warn(
          JSON.stringify({ event: "persistence.row_unsupported" }),
        );
        continue;
      }
      snapshots.push(snapshot);
    }
    return snapshots;
  }

  delete(code: string): void {
    this.db.query("DELETE FROM rooms WHERE code = ?").run(code);
  }

  close(): void {
    this.db.close();
  }

  private restrictFilePermissions(): void {
    if (this.path === ":memory:") return;
    chmodSync(this.path, 0o600);
    for (const suffix of ["-wal", "-shm"]) {
      const path = this.path + suffix;
      if (existsSync(path)) chmodSync(path, 0o600);
    }
  }
}
