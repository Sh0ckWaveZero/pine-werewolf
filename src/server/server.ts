import { Conference } from "./live-server";
import { Game } from "../shared/game";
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
};
const rooms = new Map<string, Room>();
const rates = new WeakMap<Socket, { start: number; count: number }>();
const publicOrigin = process.env.PUBLIC_ORIGIN;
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
    this.game = new Game(this.players.map((a) => a.id));
    this.rev++;
    this.opened.clear();
    this.accepted.clear();
    this.dealUntil = Date.now() + 30000;
    this.introTimer = setTimeout(() => this.beginNight(), 30000);
    this.broadcast();
  }
  beginNight() {
    clearTimeout(this.introTimer);
    this.dealUntil = 0;
    this.step();
    this.paused = !this.gm.ws;
    this.broadcast();
  }
  rev = 0;
  left = 0;
  paused = false;
  empty = 0;
  chat: { name: string; text: string; secret: boolean }[] = [];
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
            !this.game?.dead.includes(p.id))))
    );
  }
  describe(text = "") {
    return this.players.reduce(
      (msg, a) => msg.replaceAll(a.id, () => a.name),
      text,
    );
  }
  broadcast() {
    const g = this.game;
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
        ["night", "vote"].includes(g.phase)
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
          left: this.left,
          introRemaining: this.introUntil
            ? Math.max(0, this.introUntil - Date.now())
            : undefined,
          paused: this.paused,
          news: this.describe(g?.news),
          winner: g?.winner,
          info: g && !gm ? this.describe(g.info(p.id)) : "",
          targets,
          canChat:
            !this.dealUntil &&
            !this.introUntil &&
            (this.phase === "night"
              ? !!wolf && alive
              : this.phase !== "dawn" && (alive || this.phase === "end")),
          chat: this.chat.filter((c) => !c.secret || gm || wolf),
          people: this.all.map((a) => ({
            id: a.id,
            name: a.name,
            online: !!a.ws || a.bot,
            bot: a.bot,
            ready: a.ready,
            camera: a.camera && this.allowed(a),
            mute: a.mute,
            allowed: this.allowed(a),
            dead: g?.dead.includes(a.id),
            opened:
              this.dealUntil && (gm || a === p)
                ? this.opened.has(a.id)
                : undefined,
            accepted:
              this.dealUntil && (gm || a === p)
                ? this.accepted.has(a.id)
                : undefined,
            role: this.dealUntil
              ? a === p && this.opened.has(p.id)
                ? g?.roles[p.id]
                : undefined
              : gm ||
                  a === p ||
                  g?.phase === "end" ||
                  (wolf && g?.roles[a.id] === "wolf")
                ? g?.roles[a.id]
                : undefined,
            choice: gm || p === a ? g?.choices[a.id] : undefined,
          })),
        }),
      );
    }
  }
  step() {
    this.rev++;
    this.left = {
      deal: 0,
      intro: 0,
      night: 60,
      dawn: 10,
      day: 180,
      vote: 30,
      lobby: 0,
      end: 0,
    }[this.phase];
    this.paused = false;
    const g = this.game;
    if (g && ["night", "vote"].includes(g.phase))
      for (const a of this.players.filter(
        (a) => a.bot && !g.dead.includes(a.id),
      )) {
        const options = g.targets(a.id).filter((t) => t !== "abstain");
        if (options.length)
          g.choose(a.id, options[Math.floor(Math.random() * options.length)]);
      }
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
        if (m.type === "finishDeal") this.beginNight();
        return;
      }
      if (m.type === "flip") this.opened.add(p.id);
      else if (m.type === "ack" && this.opened.has(p.id))
        this.accepted.add(p.id);
      else return;
      if (this.players.every((a) => a.bot || this.accepted.has(a.id)))
        this.beginNight();
      else this.broadcast();
      return;
    }
    if (m.type === "ready" && !g && p !== this.gm) p.ready = !p.ready;
    if (m.type === "chat" && typeof m.text === "string" && m.text.trim()) {
      const secret = this.phase === "night";
      if (
        this.phase === "dawn" ||
        (secret && g?.roles[p.id] !== "wolf") ||
        (g?.dead.includes(p.id) && this.phase !== "end")
      )
        return;
      this.chat.push({
        name: p.name,
        text: m.text.trim().slice(0, 250),
        secret,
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
      ["night", "vote"].includes(g.phase) &&
      g.targets(p.id).includes(m.target)
    )
      g.choose(p.id, m.target);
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
        if (m.type === "pause") this.paused = !this.paused;
        if (m.type === "extend") this.left += 30;
        if (m.type === "next" && !this.paused) this.advance();
      }
      if (m.type === "mute")
        for (const a of this.players)
          if (a.id === m.target || m.target === "all") a.mute = !!m.value;
      if (g?.phase === "end" && m.type === "reset") {
        this.game = undefined;
        this.chat = [];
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
  for (const r of rooms.values()) {
    if (!r.all.some((a) => a.ws)) {
      if (++r.empty > 1800) {
        r.conference.close();
        rooms.delete(r.code);
      }
      continue;
    }
    r.empty = 0;
    if (!r.paused && r.left && !--r.left) {
      r.advance();
      r.broadcast();
    } else if (r.left && !r.paused)
      for (const a of r.all)
        a.ws?.send(JSON.stringify({ type: "tick", left: r.left }));
  }
}, 1000);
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
      if (await file.exists()) return new Response(file);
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
          const name = String(m.name || "")
            .trim()
            .slice(0, 20);
          if (m.type === "create" && name) {
            if (rooms.size >= 32) {
              for (const [code, old] of rooms) {
                if (!old.all.some((player) => player.ws) && old.empty > 60) {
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
            r = rooms.get(m.code);
            if (!r) return fail("ไม่พบห้องนี้ กรุณาตรวจรหัสอีกครั้ง");
            if (m.type === "resume") {
              p = r.all.find((a) => a.token === m.token);
              if (!p) return fail("เซสชันหมดอายุ");
              if (p.ws) r.drop(p);
              p.ws?.close(4001);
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
            if (r.phase === "lobby")
              r.players = r.players.filter((a) => a !== p);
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
        if (p === r.gm && r.left) r.paused = true;
        r.broadcast();
      }
    },
  },
});
console.log(server.url.href);
