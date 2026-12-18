import { Conference } from "./live-server";
import { Game, type GmRound } from "../shared/game";
import type { ServerWebSocket } from "bun";
type Socket = ServerWebSocket<{ external?: boolean; room?: Room; p?: Player }>;
type Player = {
  camera?: boolean;
  joined?: boolean;
  lastTicket?: number;
  id: string;
  name: string;
  token: string;
  ws?: Socket;
  bot: boolean;
  ready: boolean;
  mute: boolean;
  /** Quit mid-game: the seat stays until the room resets, but the session is dead. */
  left?: boolean;
};
const rooms = new Map<string, Room>();
const rates = new WeakMap<Socket, { start: number; count: number }>();
const publicOrigin = process.env.PUBLIC_ORIGIN || undefined;
if (
  publicOrigin &&
  (!publicOrigin.startsWith("https://") ||
    new URL(publicOrigin).origin !== publicOrigin)
)
  throw Error("PUBLIC_ORIGIN must be an HTTPS origin without path");

const make = (name: string, bot = false): Player => ({
  id: crypto.randomUUID(),
  name,
  token: crypto.randomUUID(),
  bot,
  ready: bot,
  mute: false,
});
class Room {
  conference = new Conference();
  authorize(p: Player, joined = false) {
    const socket = p.ws;
    if (!socket) return;
    this.conference.sync(
      p.id,
      this.allowed(p),
      (ok) => {
        if (socket === p.ws)
          socket.send(JSON.stringify({ type: "mediaStatus", ok }));
      },
      joined,
    );
  }
  drop(p: Player) {
    this.conference.drop(p.id);
    p.joined = false;
  }
  players: Player[] = [];
  game?: Game;
  introUntil = 0;
  introTimer?: ReturnType<typeof setTimeout>;
  dealUntil = 0;
  opened = new Set<string>();
  accepted = new Set<string>();
  deal() {
    clearTimeout(this.introTimer);
    this.introUntil = 0;
    this.game = new Game(this.players.map((a) => a.id), { openingDay: true, quietFirstNight: true });
    this.rev++;
    this.opened.clear();
    this.accepted.clear();
    this.dealUntil = Date.now() + 30000;
    this.introTimer = setTimeout(() => this.beginGame(), 30000);
    this.broadcast();
  }
  beginGame() {
    clearTimeout(this.introTimer);
    this.dealUntil = 0;
    this.step();
    if (!this.gm.ws) this.setPaused(true);
    this.broadcast();
  }
  rev = 0;
  left = 0;
  deadline = 0;
  /** Players who locked in their night action or vote; clears on every phase change. */
  locked = new Set<string>();
  allLockedSince = 0;
  pausedMs = 0;
  paused = false;
  emptySince = 0;
  setPaused(paused: boolean) {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      this.pausedMs = this.deadline
        ? Math.max(0, this.deadline - Date.now())
        : this.left * 1000;
      this.deadline = 0;
      this.left = Math.ceil(this.pausedMs / 1000);
    } else {
      const ms = this.pausedMs > 0 ? this.pausedMs : this.left * 1000;
      this.pausedMs = 0;
      this.deadline = ms ? Date.now() + ms : 0;
      this.left = Math.ceil(ms / 1000);
    }
  }
  remainingMs() {
    if (!this.left && !this.pausedMs && !this.deadline) return 0;
    return this.paused
      ? this.pausedMs
      : this.deadline
        ? Math.max(0, this.deadline - Date.now())
        : 0;
  }
  chatSeq = 0;
  chat: {
    id: number;
    from: string;
    name: string;
    text: string;
    secret: boolean;
    at: number;
  }[] = [];
  constructor(
    public code: string,
    public gm: Player,
  ) {}
  get all() {
    return [this.gm, ...this.players];
  }
  get phase() {
    return this.dealUntil
      ? "deal"
      : this.introUntil
        ? "intro"
        : (this.game?.phase ?? "lobby");
  }
  allowed(p: Player) {
    if (this.dealUntil) return false;
    return (
      p === this.gm ||
      (!p.mute &&
        (this.phase === "end" ||
          this.phase === "lobby" ||
          (["day", "vote"].includes(this.phase) &&
            !this.game?.dead.includes(p.id)) ||
          // Wolves talk among themselves at night. Their tracks are limited to wolves and the GM.
          (this.phase === "night" &&
            this.game?.roles[p.id] === "wolf" &&
            !this.game.dead.includes(p.id))))
    );
  }
  /** What `viewer` may learn about `a`'s media: a night-time wolf with an open mic would give the role away. */
  shownAllowed(a: Player, viewer: Player) {
    const ok = this.allowed(a);
    if (
      ok &&
      this.phase === "night" &&
      a !== this.gm &&
      viewer !== this.gm &&
      (this.game?.roles[viewer.id] !== "wolf" ||
        this.game.dead.includes(viewer.id))
    )
      return false;
    return ok;
  }
  describe(text = "") {
    return this.players.reduce(
      (msg, a) => msg.replaceAll(a.id, () => a.name),
      text,
    );
  }
  /** `Game.history` with player ids resolved to names: the GM's log during a game, everybody's reveal once it ends. */
  gmHistory(g: Game): GmRound[] {
    const name = (id: string) =>
      this.players.find((a) => a.id === id)?.name ?? "ไม่ทราบชื่อ";
    const pick = (who: { id: string; target?: string }) => ({
      name: name(who.id),
      target: who.target ? name(who.target) : undefined,
    });
    const fallen = (id: string) => ({ name: name(id), role: g.roles[id] });
    return g.history.map((round) => ({
      round: round.round,
      opening: round.opening,
      night: round.night && {
        wolves: round.night.wolves.map(pick),
        doctor: round.night.doctor && pick(round.night.doctor),
        seer: round.night.seer && { ...pick(round.night.seer), wolf: round.night.seer.wolf },
        killed: round.night.killed ? fallen(round.night.killed) : undefined,
        saved: round.night.saved,
        tie: round.night.tie?.map(name),
        quiet: round.night.quiet,
      },
      vote: round.vote && {
        votes: round.vote.votes.map((ballot) => ({
          name: name(ballot.id),
          target: name(ballot.target),
        })),
        abstained: round.vote.abstained.map(name),
        skipped: round.vote.skipped.map(name),
        exiled: round.vote.exiled ? fallen(round.vote.exiled) : undefined,
        tied: round.vote.tied?.map(name),
        noMajority: round.vote.noMajority,
      },
      left: round.left?.map(name),
    }));
  }
  broadcast() {
    const g = this.game;
    // The per-round log holds every answer and ballot: the GM's alone until the game
    // ends, when it becomes the reveal everybody may read.
    const reveal = g?.phase === "end" ? this.gmHistory(g) : undefined;
    for (const p of this.all) {
      if (!p.ws) continue;
      if (p.joined) this.authorize(p);
      const gm = p === this.gm,
        wolf = g?.roles[p.id] === "wolf",
        alive = !g?.dead.includes(p.id);
      const targets =
        !this.dealUntil &&
        g &&
        alive &&
        !gm &&
        ["night", "vote"].includes(this.phase)
          ? g.targets(p.id)
          : [];
      p.ws.send(
        JSON.stringify({
          type: "state",
          code: this.code,
          id: p.id,
          token: p.token,
          gm,
          rev: this.rev,
          phase: this.phase,
          dealRemaining: this.dealUntil
            ? Math.max(0, this.dealUntil - Date.now())
            : undefined,
          round: g?.round,
          quietNight: !!g?.quietNight,
          left: this.left,
          remainingMs: this.remainingMs(),
          introRemaining: this.introUntil
            ? Math.max(0, this.introUntil - Date.now())
            : undefined,
          paused: this.paused,
          news:
            this.phase === "deal" || this.phase === "intro"
              ? ""
              : this.describe(g?.news),
          winner: g?.winner,
          verdict: g?.lastVerdict
            ? {
                seq: g.lastVerdict.seq,
                kind: g.lastVerdict.kind,
                round: g.lastVerdict.round,
                targetName: g.lastVerdict.targetId
                  ? this.describe(g.lastVerdict.targetId)
                  : undefined,
                // Original rules: whoever dies, by wolves or by vote, is shown with their role.
                targetRole:
                  (g.lastVerdict.kind === "dawn_kill" ||
                    g.lastVerdict.kind === "vote_exile") &&
                  g.lastVerdict.targetId
                    ? g.roles[g.lastVerdict.targetId]
                    : undefined,
                noMajority: g.lastVerdict.noMajority,
                tiedNames: g.lastVerdict.tiedIds?.map((id) =>
                  this.describe(id),
                ),
                tally: g.lastVerdict.tally?.map((entry) => ({
                  name: this.describe(entry.id),
                  votes: entry.votes,
                })),
                abstainCount: g.lastVerdict.abstainCount,
                winner: g.lastVerdict.winner,
              }
            : undefined,
          info: g && !gm ? this.describe(g.info(p.id)) : "",
          history: reveal ?? (gm && g ? this.gmHistory(g) : undefined),
          targets,
          canChat:
            !this.dealUntil &&
            !this.introUntil &&
            (this.phase === "night"
              ? !!wolf && alive
              : this.phase !== "dawn" && (alive || this.phase === "end")),
          chat: this.chat.filter((c) => !c.secret || gm || (wolf && alive)),
          people: this.all.map((a) => ({
            id: a.id,
            name: a.name,
            online: !!a.ws || a.bot,
            bot: a.bot,
            ready: a.ready,
            camera: a.camera && this.shownAllowed(a, p),
            mute: a.mute,
            allowed: this.shownAllowed(a, p),
            dead: g?.dead.includes(a.id),
            fate: g?.fate[a.id],
            opened:
              this.dealUntil && (gm || a === p)
                ? this.opened.has(a.id)
                : undefined,
            accepted:
              this.dealUntil && (gm || a === p)
                ? this.accepted.has(a.id)
                : undefined,
            role: this.dealUntil
              ? gm || (a === p && this.opened.has(p.id))
                ? g?.roles[a.id]
                : undefined
              : gm ||
                  a === p ||
                  (g?.phase === "end" && g.winner) ||
                  // The dead are shown with their roles, and wolves know their pack.
                  g?.dead.includes(a.id) ||
                  (wolf && g?.roles[a.id] === "wolf")
                ? g?.roles[a.id]
                : undefined,
            choice: gm || p === a ? g?.choices[a.id] : undefined,
            locked:
              gm ||
              p === a ||
              (this.phase === "night" && wolf && g?.roles[a.id] === "wolf")
                ? this.locked.has(a.id)
                : undefined,
          })),
        }),
      );
    }
  }
  step() {
    this.rev++;
    this.locked.clear();
    this.allLockedSince = 0;
    this.left = {
      deal: 0,
      intro: 0,
      night: this.game?.quietNight ? 30 : 60,
      dawn: 10,
      day: 180,
      vote: 30,
      lobby: 0,
      end: 0,
    }[this.phase];
    this.paused = false;
    this.pausedMs = 0;
    this.deadline = this.left ? Date.now() + this.left * 1000 : 0;
    const g = this.game;
    if (g && ["night", "vote"].includes(this.phase))
      for (const a of this.players.filter(
        (a) => a.bot && !g.dead.includes(a.id),
      )) {
        const options = g.targets(a.id).filter((t) => t !== "abstain");
        if (options.length)
          g.choose(a.id, options[Math.floor(Math.random() * options.length)]);
      }
  }
  /** Take a non-GM player out for good. Mid-game they forfeit and stay as a dead seat until reset. */
  leave(p: Player) {
    this.drop(p);
    this.locked.delete(p.id);
    const g = this.game;
    if (!g) {
      this.players = this.players.filter((a) => a !== p);
      if (this.introUntil) {
        clearTimeout(this.introTimer);
        this.introUntil = 0;
        this.rev++;
      }
    } else {
      p.left = true;
      p.token = crypto.randomUUID();
      p.ready = false;
      if (g.forfeit(p.id)) {
        if (g.phase === "end") {
          this.dealUntil = 0;
          this.step();
        } else if (
          this.dealUntil &&
          this.players.every((a) => a.bot || a.left || this.accepted.has(a.id))
        )
          this.beginGame();
      }
    }
    p.ws = undefined;
    p.camera = false;
    this.broadcast();
  }
  /** True when every live player with an action has chosen and locked in (bots count as locked, at least one human must act). */
  allLocked() {
    const g = this.game;
    if (this.paused || !g || !["night", "vote"].includes(this.phase)) return false;
    const actors = this.players.filter((a) => g.targets(a.id).length > 0);
    return (
      actors.some((a) => !a.bot) &&
      actors.every(
        (a) =>
          a.bot || (g.choices[a.id] !== undefined && this.locked.has(a.id)),
      )
    );
  }
  advance() {
    this.game!.next();
    this.step();
  }
  act(p: Player, m: any) {
    const g = this.game;
    if (m.type === "camera") p.camera = this.allowed(p) && !!m.value;
    if (this.introUntil) {
      if (p === this.gm && m.type === "skipIntro" && m.rev === this.rev)
        this.deal();
      return;
    }
    if (this.dealUntil) {
      if (m.rev !== this.rev || Date.now() < this.dealUntil - 21000) return;
      if (p === this.gm) {
        if (m.type === "finishDeal") this.beginGame();
        return;
      }
      if (m.type === "flip") this.opened.add(p.id);
      else if (m.type === "ack" && this.opened.has(p.id))
        this.accepted.add(p.id);
      else return;
      if (this.players.every((a) => a.bot || a.left || this.accepted.has(a.id)))
        this.beginGame();
      else this.broadcast();
      return;
    }
    if (m.type === "ready" && !g && p !== this.gm) p.ready = !p.ready;
    if (m.type === "chat" && typeof m.text === "string" && m.text.trim()) {
      if (m.rev !== this.rev) return;
      const secret = this.phase === "night";
      if (
        this.phase === "dawn" ||
        (secret && g?.roles[p.id] !== "wolf") ||
        (g?.dead.includes(p.id) && this.phase !== "end")
      )
        return;
      this.chat.push({
        id: ++this.chatSeq,
        from: p.id,
        name: p.name,
        text: m.text.trim().slice(0, 250),
        secret,
        at: Date.now(),
      });
      this.chat = this.chat.slice(-80);
    }
    if (
      m.type === "choose" &&
      g &&
      m.rev === this.rev &&
      !this.paused &&
      p !== this.gm &&
      !g.dead.includes(p.id) &&
      ["night", "vote"].includes(this.phase) &&
      g.targets(p.id).includes(m.target)
    ) {
      g.choose(p.id, m.target);
      this.locked.delete(p.id);
    }
    if (
      m.type === "lock" &&
      g &&
      m.rev === this.rev &&
      !this.paused &&
      p !== this.gm &&
      !g.dead.includes(p.id) &&
      ["night", "vote"].includes(this.phase) &&
      g.choices[p.id] !== undefined
    ) {
      if (m.value === false) this.locked.delete(p.id);
      else this.locked.add(p.id);
    }
    if (p === this.gm && this.rev === m.rev) {
      if (!g && m.type === "bots")
        while (this.players.length < 8)
          this.players.push(make("BOT " + (this.players.length + 1), true));
      if (!g && m.type === "remove")
        this.players = this.players.filter((a) => {
          if (a.id !== m.target) return true;
          this.drop(a);
          a.ws?.close(4001);
          a.ws = undefined;
          return false;
        });
      if (
        !g &&
        m.type === "start" &&
        this.players.length === 8 &&
        this.players.every((a) => a.ready && (a.bot || a.ws))
      ) {
        this.rev++;
        this.introUntil = Date.now() + 7000;
        this.introTimer = setTimeout(() => this.deal(), 7000);
        for (const a of this.players) a.camera = false;
      }
      if (g && g.phase !== "end") {
        if (m.type === "pause") this.setPaused(!this.paused);
        if (m.type === "extend") {
          if (this.paused) {
            this.pausedMs = (this.pausedMs || this.left * 1000) + 30000;
            this.left = Math.ceil(this.pausedMs / 1000);
          } else if (this.deadline) {
            this.deadline += 30000;
            this.left = Math.ceil((this.deadline - Date.now()) / 1000);
          }
        }
        if (m.type === "next" && !this.paused) this.advance();
      }
      if (m.type === "mute")
        for (const a of this.players)
          if (a.id === m.target || m.target === "all") a.mute = !!m.value;
      if (g?.phase === "end" && m.type === "reset") {
        this.game = undefined;
        this.chat = [];
        this.players = this.players.filter((a) => !a.left);
        for (const a of this.players) {
          a.ready = a.bot;
          a.mute = false;
        }
        this.step();
      }
    }
    this.broadcast();
  }
}
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (!r.all.some((a) => a.ws)) {
      if (!r.emptySince) r.emptySince = now;
      else if (now - r.emptySince > 1_800_000) {
        r.conference.close();
        rooms.delete(r.code);
      }
      continue;
    }
    r.emptySince = 0;
    if (r.allLocked()) {
      if (!r.allLockedSince) r.allLockedSince = now;
      else if (now - r.allLockedSince >= 1500) {
        r.advance();
        r.broadcast();
        continue;
      }
    } else r.allLockedSince = 0;
    if (r.paused || !r.deadline) continue;
    const remaining = r.deadline - now;
    if (remaining <= 0) {
      r.advance();
      r.broadcast();
    } else {
      const nextLeft = Math.ceil(remaining / 1000);
      if (nextLeft !== r.left) {
        r.left = nextLeft;
        for (const a of r.all)
          a.ws?.send(
            JSON.stringify({
              type: "tick",
              left: r.left,
              remainingMs: remaining,
            }),
          );
      }
    }
  }
}, 100);
const server = Bun.serve<{ external?: boolean; room?: Room; p?: Player }>({
  port: Number(process.env.PORT || 3210),
  hostname: process.env.HOST || "127.0.0.1",
  async fetch(req, s) {
    const u = new URL(req.url);
    if (u.pathname === "/werewolf") {
      return new Response(null, {
        status: 308,
        headers: { Location: "/werewolf/" + u.search },
      });
    }
    const mounted = u.pathname.startsWith("/werewolf/");
    const path = mounted ? u.pathname.slice("/werewolf".length) : u.pathname;
    const origin = req.headers.get("origin");
    const publicGame = mounted && u.host === "game.midseelee.com";
    const expectedOrigin =
      publicOrigin ?? (publicGame ? "https://game.midseelee.com" : u.origin);
    if (
      path === "/ws" &&
      origin === expectedOrigin &&
      s.upgrade(req, {
        data: { external: expectedOrigin.startsWith("https:") },
      })
    )
      return;
    if (path === "/" || /^\/(assets\/[\w.-]+|forest\.webp)$/.test(path)) {
      const file = Bun.file("dist" + (path === "/" ? "/index.html" : path));
      if (await file.exists()) {
        const headers = {
          "Cache-Control":
            path === "/"
              ? "no-cache, no-store, must-revalidate"
              : path.startsWith("/assets/")
                ? "public, max-age=31536000, immutable"
                : "public, max-age=3600",
        };
        if (path !== "/") return new Response(file, { headers });
        // Link previews need absolute URLs, so the page learns its own address here.
        const site =
          (publicOrigin ??
            (publicGame ? "https://game.midseelee.com" : u.origin)) +
          (mounted ? "/werewolf/" : "/");
        const html = (await file.text()).replaceAll(
          "__SITE_URL__",
          site.replace(/[&"<>]/g, ""),
        );
        return new Response(html, {
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
        });
      }
    }
    return new Response("Not found", { status: 404 });
  },
  websocket: {
    maxPayloadLength: 4096,
    idleTimeout: 120,
    message(ws, raw) {
      const fail = (error: string) => {
        ws.send(JSON.stringify({ type: "error", error }));
      };
      try {
        const now = Date.now();
        let limit = rates.get(ws);
        if (!limit || now - limit.start >= 1000) {
          limit = { start: now, count: 0 };
          rates.set(ws, limit);
        }
        if (++limit.count > 30) {
          ws.close(1008);
          return;
        }
        const m = JSON.parse(String(raw));
        let { room: r, p } = ws.data;
        if (!r || !p) {
          if (m.type === "probe" && Array.isArray(m.sessions)) {
            const seen = new Set<string>();
            const live = [];
            for (const entry of m.sessions.slice(0, 6)) {
              if (!entry || typeof entry !== "object") continue;
              const code = String(entry.code || "")
                .trim()
                .toUpperCase();
              const token = typeof entry.token === "string" ? entry.token : "";
              if (!code || !token || seen.has(code)) continue;
              const room = rooms.get(code);
              const match = room?.all.find((a) => a.token === token);
              if (!room || !match) continue;
              seen.add(code);
              live.push({
                code: room.code,
                name: match.name,
                gm: match === room.gm,
                phase: room.phase,
                round: room.game?.round ?? 0,
                players: room.players.length,
                activeHere: !!match.ws,
              });
            }
            ws.send(JSON.stringify({ type: "probeResult", rooms: live }));
            return;
          }
          const name = String(m.name || "")
            .trim()
            .slice(0, 20);
          if (m.type === "create" && name) {
            if (rooms.size >= 32) {
              for (const [code, old] of rooms) {
                if (
                  !old.all.some((player) => player.ws) &&
                  old.emptySince &&
                  now - old.emptySince > 60_000
                ) {
                  old.conference.close();
                  rooms.delete(code);
                  break;
                }
              }
            }
            if (rooms.size >= 32) return fail("ห้องเต็ม กรุณาลองอีกครั้ง");
            let code;
            do {
              code = crypto.randomUUID().slice(0, 6).toUpperCase();
            } while (rooms.has(code));
            p = make(name);
            r = new Room(code, p);
            rooms.set(code, r);
          } else {
            r = rooms.get(
              String(m.code || "")
                .trim()
                .toUpperCase(),
            );
            if (!r) return fail("ไม่พบห้องนี้ กรุณาตรวจรหัสอีกครั้ง");
            if (m.type === "resume") {
              p = r.all.find((a) => a.token === m.token);
              if (!p) return fail("เซสชันหมดอายุ");
              if (p.ws) r.drop(p);
              p.ws?.close(4003);
            } else if (m.type === "join" && name) {
              if (r.game || r.players.length >= 8)
                return fail("ห้องเต็มหรือเกมเริ่มแล้ว");
              if (r.all.some((a) => a.name === name))
                return fail("มีคนใช้ชื่อนี้แล้ว");
              p = make(name);
              r.players.push(p);
            } else return fail("กรุณาใส่ชื่อ");
          }
          ws.data = { room: r, p };
          p.ws = ws;
          p.lastTicket = 0;
          r.broadcast();
          return;
        }
        if (p.ws !== ws) return;
        if (m.type === "mediaTicket") {
          if (
            ws.data.external &&
            !process.env.LIVEKIT_URL?.startsWith("wss://")
          ) {
            ws.send(
              JSON.stringify({ type: "mediaStatus", ok: false, offline: true }),
            );
            return;
          }
          if (p.lastTicket) return;
          p.lastTicket = Date.now();
          const owner = p;
          r.conference
            .ticket(p.id)
            .then((ticket) => {
              if (owner.ws === ws) ws.send(JSON.stringify(ticket));
            })
            .catch(() =>
              ws.send(JSON.stringify({ type: "mediaStatus", ok: false })),
            );
          return;
        }
        if (m.type === "mediaJoined") {
          if (!p.lastTicket || p.joined) return;
          p.joined = true;
          r.authorize(p, true);
          return;
        }

        if (m.type === "leave") {
          if (p === r.gm) {
            clearTimeout(r.introTimer);
            r.conference.close();
            rooms.delete(r.code);
            for (const a of r.all) a.ws?.close(4001);
          } else {
            r.leave(p);
            ws.close(4001);
          }
          return;
        }
        if (
          [
            "camera",
            "ready",
            "chat",
            "choose",
            "lock",
            "bots",
            "remove",
            "start",
            "skipIntro",
            "flip",
            "ack",
            "finishDeal",
            "pause",
            "extend",
            "next",
            "mute",
            "reset",
          ].includes(m.type)
        )
          r.act(p, m);
      } catch {
        fail("ทำรายการไม่ได้");
      }
    },
    close(ws) {
      const { room: r, p } = ws.data;
      if (r && p && p.ws === ws) {
        r.drop(p);
        p.ws = undefined;
        p.camera = false;
        if (p === r.gm && r.left) r.setPaused(true);
        r.broadcast();
      }
    },
  },
});
console.log(server.url.href);
