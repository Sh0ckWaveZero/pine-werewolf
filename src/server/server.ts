import { callOf, introRoles, nightCalls, opensEyes } from "../shared/night";
import { POWER } from "./app.js";
import { parseTrustedProxyIPs, resolveClientIP } from "./client-ip";
import { CreationQuota } from "./creation-quota";
import { Game, type GameSnapshot, type GmRound, type GmVote, type VoteRecord } from "../shared/game";
import { daySeconds, DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, decks, deckError, roleCountsFor, ROLES, type Counts, type Role, type Rules, isWolf, roleLabels } from "../shared/roles";
import type { ServerWebSocket } from "bun";
import { type Mic, type MicError, stillHears } from "../shared/discord";
import { account, Auth, loginConfig } from "./auth";
import { botConfig, Microphones } from "./discord";
import { type MatchResult, type Member, Members } from "./members";
import { matchXP } from "../shared/levels";
import {
  RoomPersistence,
  type RoomSnapshot,
  type SavedPlayer,
} from "./persistence";
type SocketData = {
  clientIP?: string;
  /** Who is signed in on this browser. */
  member?: Member;
  /** Kept while the session could not be read, to ask once more before turning someone away. */
  cookie?: string;
  room?: Room;
  p?: Player;
};
type Socket = ServerWebSocket<SocketData>;
type Player = {
  id: string;
  name: string;
  token: string;
  ws?: Socket;
  bot: boolean;
  ready: boolean;
  /** Quit mid-game: the seat stays until the room resets, but the session is dead. */
  left?: boolean;
  /** The account this seat belongs to: whose level grows and whose microphone the GM controls. */
  member?: Member;
  /** The account that sat down here, also when `member` no longer links it. */
  owner?: string;
  /** The owner signed out: only that account can take the seat back. */
  signedOut?: boolean;
  /** XP from the game that just ended, once it is safely stored. */
  earned?: number;
  muted?: boolean;
  /** Their Discord picture. The table sees it only while they are the GM. */
  picture?: string;
  /** Orders Discord has not answered yet. */
  micOrders?: number;
  micError?: MicError;
};
const rooms = new Map<string, Room>();
const roomPersistence = new RoomPersistence();
const { login, missing } = loginConfig();
const members = login && new Members(login.database);
const auth = login && members && new Auth(login, members);
const bot = auth && botConfig();
const microphones = bot && new Microphones(bot);
const sockets = new Set<Socket>();
const rates = new WeakMap<Socket, { start: number; count: number }>();
const creationQuota = new CreationQuota();
const trustedProxies = parseTrustedProxyIPs(process.env.TRUSTED_PROXY_IPS);
let shuttingDown = false;
/** True when the text is a well-formed URL whose origin is exactly that text: no path, query or hash. */
function isExactOrigin(value: string) {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}
const publicOrigin = process.env.PUBLIC_ORIGIN || undefined;
if (
  publicOrigin &&
  (!publicOrigin.startsWith("https://") || !isExactOrigin(publicOrigin))
)
  throw Error("PUBLIC_ORIGIN must be an HTTPS origin without path");

const make = (name: string, bot = false): Player => ({
  id: crypto.randomUUID(),
  name,
  token: crypto.randomUUID(),
  bot,
  ready: bot,
});
class Room {
  players: Player[] = [];
  /** Seats at the table, GM not included. Fixed once the game starts. */
  size = DEFAULT_PLAYERS;
  deck = 0;
  rules: Rules = "original";
  counts?: Counts;
  game?: Game;
  /** Names the current game in the members' results; gone once they are written. */
  match?: string;
  introUntil = 0;
  introTimer?: ReturnType<typeof setTimeout>;
  introPaused = false;
  introRemainingMs = 0;
  dealUntil = 0;
  dealPaused = false;
  dealRemainingMs = 0;
  opened = new Set<string>();
  accepted = new Set<string>();
  deal() {
    clearTimeout(this.introTimer);
    this.introUntil = 0;
    this.introPaused = false;
    this.introRemainingMs = 0;
    this.game = new Game(this.players.map((a) => a.id), { openingDay: true, deck: this.deck, counts: this.counts, rules: this.rules });
    this.match = crypto.randomUUID();
    for (const a of this.players) a.earned = undefined;
    this.introduced = 0;
    this.rev++;
    this.opened.clear();
    this.accepted.clear();
    this.dealUntil = Date.now() + 30000;
    this.dealPaused = false;
    this.dealRemainingMs = 0;
    this.introTimer = setTimeout(() => this.beginGame(), 30000);
    this.broadcast();
  }
  beginGame(introduce = true) {
    clearTimeout(this.introTimer);
    this.dealUntil = 0;
    this.dealPaused = false;
    this.dealRemainingMs = 0;
    this.step();
    if (!this.gm.ws) this.setPaused(true);
    else if (introduce) this.setTour(0);
    this.broadcast();
  }
  rev = 0;
  left = 0;
  deadline = 0;
  /** Players who locked in their night action or vote; clears on every phase change. */
  locked = new Set<string>();
  /** The step of the first day's role introduction: the welcome, one per role, the closing words. The clock stands still meanwhile. */
  tour?: number;
  /** The finished game whose players already got their microphones back. */
  reopened?: string;
  /** Counts the GM's microphone orders, so an overtaken one opens nobody. */
  private talks = 0;
  /** The furthest step of it reached: those roles have opened their eyes and met their own side. */
  introduced = 0;
  /** Which of tonight's calls is on. */
  call = 0;
  allLockedSince = 0;
  pausedMs = 0;
  paused = false;
  emptySince = 0;
  private savedIntroSecond = -1;
  private savedDealSecond = -1;
  private savedGameSecond = -1;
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
  remainingMs(now = Date.now()) {
    if (!this.left && !this.pausedMs && !this.deadline) return 0;
    return this.paused
      ? this.pausedMs
      : this.deadline
        ? Math.max(0, this.deadline - now)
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
    return this.dealUntil || this.dealPaused
      ? "deal"
      : this.introUntil || this.introPaused
        ? "intro"
        : (this.game?.phase ?? "lobby");
  }
  private remainingUntil(until: number, now: number) {
    return until ? Math.max(0, until - now) : 0;
  }
  persist(now = Date.now()) {
    if (rooms.get(this.code) !== this) return;
    const savePlayer = (player: Player): SavedPlayer => ({
      id: player.id,
      name: player.name,
      token: player.token,
      bot: player.bot,
      ready: player.ready,
      left: player.left,
      member: player.member,
      owner: player.owner,
      signedOut: player.signedOut,
      muted: player.muted,
      picture: player.picture,
    });
    const snapshot: RoomSnapshot = {
      version: 1,
      code: this.code,
      size: this.size, deck: this.deck, counts: this.counts, rules: this.rules,
      tour: this.tour,
      introduced: this.introduced,
      call: this.call,
      match: this.match,
      phase: this.phase,
      gm: savePlayer(this.gm),
      players: this.players.map(savePlayer),
      game: this.game?.snapshot(),
      introRemainingMs: this.introPaused
        ? this.introRemainingMs
        : this.remainingUntil(this.introUntil, now),
      dealRemainingMs: this.dealPaused
        ? this.dealRemainingMs
        : this.remainingUntil(this.dealUntil, now),
      rev: this.rev,
      left: this.left,
      remainingMs: this.remainingMs(now),
      paused: this.paused,
      opened: [...this.opened],
      accepted: [...this.accepted],
      locked: [...this.locked],
      chatSeq: this.chatSeq,
      chat: structuredClone(this.chat),
      emptySince: this.emptySince,
    };
    try {
      roomPersistence.save(snapshot);
    } catch {
      lifecycleLog("persistence.write_failed");
    }
  }
  persistTimerProgress(now: number) {
    let changed = false;
    if (this.introUntil) {
      const second = Math.ceil(this.remainingUntil(this.introUntil, now) / 1000);
      if (second !== this.savedIntroSecond) {
        this.savedIntroSecond = second;
        changed = true;
      }
    }
    if (this.dealUntil) {
      const second = Math.ceil(this.remainingUntil(this.dealUntil, now) / 1000);
      if (second !== this.savedDealSecond) {
        this.savedDealSecond = second;
        changed = true;
      }
    }
    if (this.deadline && !this.paused) {
      const second = Math.ceil(this.remainingUntil(this.deadline, now) / 1000);
      if (second !== this.savedGameSecond) {
        this.savedGameSecond = second;
        changed = true;
      }
    }
    if (changed) this.persist(now);
  }
  pauseTransitionTimers(now = Date.now()) {
    if (this.introUntil) {
      this.introRemainingMs = this.remainingUntil(this.introUntil, now);
      this.introUntil = 0;
      this.introPaused = true;
      clearTimeout(this.introTimer);
    }
    if (this.dealUntil) {
      this.dealRemainingMs = this.remainingUntil(this.dealUntil, now);
      this.dealUntil = 0;
      this.dealPaused = true;
      clearTimeout(this.introTimer);
    }
  }
  resumeTransitionTimers() {
    if (this.introPaused) {
      this.introPaused = false;
      this.introUntil = Date.now() + this.introRemainingMs;
      this.introTimer = setTimeout(() => this.deal(), this.introRemainingMs);
      this.introRemainingMs = 0;
      this.persist();
      return true;
    }
    if (this.dealPaused) {
      this.dealPaused = false;
      this.dealUntil = Date.now() + this.dealRemainingMs;
      this.introTimer = setTimeout(() => this.beginGame(), this.dealRemainingMs);
      this.dealRemainingMs = 0;
      this.persist();
      return true;
    }
    return false;
  }
  static restore(snapshot: RoomSnapshot, now = Date.now()) {
    // Snapshots written before seats became adjustable have no size; every room had eight.
    const size = snapshot.size ?? DEFAULT_PLAYERS;
    if (
      !snapshot.code ||
      !snapshot.gm ||
      !Array.isArray(snapshot.players) ||
      !Number.isInteger(size) ||
      size < MIN_PLAYERS ||
      size > MAX_PLAYERS ||
      snapshot.players.length > size ||
      !["lobby", "intro", "deal", "night", "dawn", "day", "vote", "hunt", "end"].includes(snapshot.phase)
    )
      throw new Error("Invalid saved room");
    const restorePlayer = (saved: SavedPlayer): Player => ({
      ...saved,
      ws: undefined,
    });
    const room = new Room(snapshot.code, restorePlayer(snapshot.gm));
    room.size = size;
    room.deck = snapshot.deck ?? 0;
    room.rules = snapshot.rules ?? "classic";
    room.counts = snapshot.counts;
    room.players = snapshot.players.map(restorePlayer);
    room.game = snapshot.game ? Game.restore(snapshot.game) : undefined;
    room.rev = snapshot.rev;
    room.left = snapshot.left;
    room.pausedMs = snapshot.remainingMs;
    room.paused = !!room.game && room.game.phase !== "end" && snapshot.phase !== "deal" && snapshot.tour === undefined;
    room.tour = snapshot.tour;
    room.introduced = snapshot.introduced ?? 0;
    room.call = snapshot.call ?? 0;
    room.match = snapshot.match;
    room.deadline = 0;
    if (room.paused) room.left = Math.ceil(room.pausedMs / 1000);
    room.introPaused = snapshot.phase === "intro";
    room.introRemainingMs = Math.max(0, snapshot.introRemainingMs);
    room.dealPaused = snapshot.phase === "deal";
    room.dealRemainingMs = Math.max(0, snapshot.dealRemainingMs);
    room.opened = new Set(snapshot.opened);
    room.accepted = new Set(snapshot.accepted);
    room.locked = new Set(snapshot.locked);
    room.chatSeq = snapshot.chatSeq;
    room.chat = structuredClone(snapshot.chat);
    room.emptySince = snapshot.emptySince || now;
    room.allLockedSince = 0;
    return room;
  }
  away(p: Player) {
    const powers = this.game?.powers;
    return this.phase !== "end" && powers?.exiled === p.id && !powers.recalled && !this.game?.dead.includes(p.id);
  }
  /** The people the GM keeps muted on Discord while the rest of the table talks. */
  silent() {
    const g = this.game;
    const dead = new Set(g?.dead);
    return this.players.filter(
      (a) => !a.bot && (dead.has(a.id) || g?.powers.silenced === a.id || this.away(a)),
    );
  }
  /**
   * Gives the seat to the Discord account signed in on this browser. An account holds one seat across
   * every room, so only one GM ever controls its microphone and nobody escapes a mute through a second room.
   */
  link(p: Player, member?: Member) {
    if (!member || p === this.gm || p.member?.id === member.id || (p.member && this.game)) return;
    const held = seatOf(member.id);
    if (held) {
      const { room, seat } = held;
      const playing = room.game && room.game.phase !== "end" && !seat.left && room.gm.ws;
      if (room === this || playing) return;
      room.unlink(seat);
      room.broadcast();
    }
    if (p.member) this.unlink(p);
    p.member = member;
  }
  /** Takes the Discord account off a seat, and with it the GM's say over the microphone. */
  unlink(seat: Player) {
    this.release(seat);
    seat.member = undefined;
    seat.earned = undefined;
  }
  /** The GM's order for one seat or for "all". Only connected players of this room can be reached. */
  mic(p: Player, m: any) {
    if (p !== this.gm || !microphones || typeof m.value !== "boolean" || typeof m.target !== "string") return;
    if (m.target === "awake") {
      if (!m.value) void this.talkToAwake();
      return this.broadcast(this.gm);
    }
    // A newer order for a microphone replaces a conversation that is still being set up.
    this.talks++;
    const seats = this.players.filter((a) =>
      m.target === "all"
        // Whoever left the game is past muting, but may still need their microphone back.
        ? a.member && !(a.left && m.value)
        : a.member && a.id === m.target,
    );
    for (const seat of seats) void this.setMic(seat, m.value);
    if (seats.length) this.broadcast(this.gm);
  }
  /**
   * The GM wants to talk with the role that is awake: everyone else is muted first, then that role is opened.
   * If someone who should be quiet could not be muted, nobody is opened.
   */
  private async talkToAwake() {
    const step = this.tour;
    const role = step ? introRoles(this.counts ?? roleCountsFor(this.size, this.deck))[step - 1] : undefined;
    if (!role) return;
    const order = ++this.talks;
    const linked = this.players.filter((a) => a.member && !a.left);
    const awake = new Set(linked.filter((a) => opensEyes(this.game?.roles[a.id], role)));
    if (!awake.size) return;
    const errors = await Promise.all(
      linked.filter((a) => !awake.has(a) && (!a.muted || a.micOrders)).map((a) => this.setMic(a, true)),
    );
    if (order !== this.talks || this.tour !== step || errors.some(stillHears)) return;
    for (const seat of this.players) if (awake.has(seat)) void this.setMic(seat, false);
  }
  private async setMic(seat: Player, mute: boolean): Promise<MicError | undefined> {
    if (!microphones || !seat.member) return;
    seat.micOrders = (seat.micOrders ?? 0) + 1;
    seat.micError = undefined;
    const error = await microphones.set(seat.member.discord, mute);
    seat.micOrders--;
    seat.micError = error;
    if (!error) seat.muted = mute;
    if (!shuttingDown) {
      this.broadcast(this.gm);
      if (this.players.includes(seat)) this.broadcast(seat);
    }
    return error;
  }
  /** Unmutes someone the GM is about to lose control of: nobody in the game could do it afterwards. */
  release(seat: Player) {
    if (seat.muted || seat.micOrders) void this.setMic(seat, false);
  }
  /** Forgets the room and frees every microphone it still holds. */
  close() {
    clearTimeout(this.introTimer);
    rooms.delete(this.code);
    roomPersistence.delete(this.code);
    for (const a of this.players) this.release(a);
  }
  private finishMatch() {
    const g = this.game;
    if (!this.match || g?.phase !== "end") return;
    // Nothing is secret any more, so everyone may talk again. Once per game: afterwards the GM's orders stand.
    if (this.reopened !== this.match) {
      this.reopened = this.match;
      for (const a of this.players) this.release(a);
    }
    const winners = new Set(g.winners());
    const players = this.players.flatMap((a) =>
      a.member && !a.left ? [{ member: a.member.id, won: winners.has(a.id) }] : [],
    );
    try {
      if (players.length) roomPersistence.queueResult({ match: this.match, ended: Date.now(), players });
      this.match = undefined;
      void flushResults();
    } catch {
      lifecycleLog("members.queue_failed");
    }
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
    const ballots = (vote: VoteRecord): GmVote => ({
      votes: vote.votes.map((ballot) => ({
        name: name(ballot.id),
        target: name(ballot.target),
      })),
      abstained: vote.abstained.map(name),
      skipped: vote.skipped.map(name),
      spared: vote.spared && name(vote.spared),
      shot: vote.shot && name(vote.shot),
      exiled: vote.exiled ? fallen(vote.exiled) : undefined,
      tied: vote.tied?.map(name),
      noMajority: vote.noMajority,
    });
    return g.history.map((round) => ({
      round: round.round,
      events: round.events?.map(e => this.describe(e)),
      opening: round.opening,
      night: round.night && {
        wolves: round.night.wolves.map(pick),
        fallen: round.night.fallen?.map(fallen),
        actions: round.night.actions?.map(({id,target,role,seen}) =>
          roleLabels[role ?? g.roles[id]] + " · " + name(id) + " → " + name(target) +
          (role === "mystic" && seen ? " · " + roleLabels[seen] : "")),
        doctor: round.night.doctor && pick(round.night.doctor),
        seer: round.night.seer && { ...pick(round.night.seer), wolf: round.night.seer.wolf },
        killed: round.night.killed ? fallen(round.night.killed) : undefined,
        saved: round.night.saved,
        tie: round.night.tie?.map(name),
      },
      firstVote: round.firstVote && ballots(round.firstVote),
      vote: round.vote && ballots(round.vote),
      left: round.left?.map(name),
    }));
  }
  /** Sends everyone their own view of the room, or only one person theirs. */
  broadcast(only?: Player) {
    this.finishMatch();
    this.persist();
    const g = this.game;
    // The per-round log holds every answer and ballot: the GM's alone until the game
    // ends, when it becomes the reveal everybody may read.
    const reveal = g?.phase === "end" ? this.gmHistory(g) : undefined;
    // How many ballots are in, never for whom, and the same for the GM and every player.
    const voteProgress =
      g && this.phase === "vote"
        ? (() => {
            const dead = new Set(g.dead);
            const voters = this.players.filter((a) => !dead.has(a.id) && a.id !== g.powers.exiled);
            return {
              cast: voters.filter((a) => g.choices[a.id] !== undefined).length,
              total: voters.length,
            };
          })()
        : undefined;
    const dead = new Set(g?.dead ?? []);
    const mics: Mic[] | undefined = microphones && this.players.filter((a) => !a.bot).map((a) => ({
      id: a.id,
      discord: a.member?.name,
      muted: !!a.muted,
      busy: !!a.micOrders,
      error: a.micError,
    }));
    for (const p of only ? [only] : this.all) {
      if (!p.ws) continue;
      const gm = p === this.gm,
        wolf = isWolf(g?.roles[p.id]),
        alive = !dead.has(p.id);
      const live = g && this.phase !== "deal" && this.phase !== "intro" ? g : undefined;
      const powers = live?.powers;
      const ghost = live?.roles[p.id] === "ghost";
      const away = this.away(p);
      const targets =
        !this.dealUntil &&
        !this.dealPaused &&
        g &&
        (alive || g.shooter === p.id) &&
        !gm &&
        ["night", "vote", "hunt"].includes(this.phase)
          ? this.asleep(p.id) ? [] : g.targets(p.id)
          : [];
      p.ws.send(
        JSON.stringify({
          type: "state",
          code: this.code,
          size: this.size, deck: this.deck, counts: this.counts, rules: this.rules,
          silent: gm ? this.silent().map((a) => a.name) : undefined,
          mics: gm ? mics : undefined,
          voiceOff: (!gm && p.muted) || undefined,
          linked: !!p.member,
          earned: this.phase === "end" && p.earned && p.member?.xp !== undefined ? { gained: p.earned, total: p.member.xp } : undefined,
          power: gm && !g ? POWER : undefined,
          away,
          blockedVote: powers?.exiled === p.id && this.phase !== "end",
          recall: gm ? this.players.find(a => this.away(a))?.id : undefined,
          recalled: powers?.exiled === p.id && powers.recalled,
          notice: powers?.notices?.[p.id]?.[0] && this.describe(powers.notices[p.id][0]),
          partner: powers?.lovers?.includes(p.id) ? powers.lovers.find(id => id !== p.id) : undefined,
          member: powers?.cult?.includes(p.id),
          lost: powers?.lost?.includes(p.id),
          disqualified: this.phase === "end" ? powers?.lost : undefined,
          trial: gm || live?.juror(p.id) ? powers?.accuse?.id : undefined,
          stage: live?.phase === "night" && powers?.brew ? "witch" : undefined,
          prey: gm ? powers?.prey : live?.healable(p.id),
          heal: gm || live?.roles[p.id] === "witch" ? powers?.heal : undefined,
          juryVote: powers?.jury?.[p.id],
          signal: powers?.signal && this.describe(powers.signal),
          cupidReady: live?.roles[p.id] === "cupid" && this.phase === "night" ? !!powers?.cupidFirst : undefined,
          ghostRemaining: ghost ? 4 - (powers?.signals ?? 0) : undefined,
          canSignal: ghost && this.phase === "day" && powers?.signalDay !== live?.dayNumber && (powers?.signals ?? 0) < 4,
          id: p.id,
          token: p.token,
          gm,
          rev: this.rev,
          phase: this.phase,
          dealRemaining: this.dealUntil
            ? Math.max(0, this.dealUntil - Date.now())
            : this.dealPaused
              ? this.dealRemainingMs
            : undefined,
          round: g?.round,
          timeUp: this.timeUp,
          tour: this.tour,
          call: this.called,
          calls: gm && this.phase === "night" ? this.calls : undefined,
          awake: this.phase === "night" && alive && !gm ? !this.asleep(p.id) : undefined,
          canTour: gm && this.openingDay ? true : undefined,
          allLocked: gm ? this.allLocked() : undefined,
          left: this.left,
          remainingMs: this.remainingMs(),
          introRemaining: this.introUntil
            ? Math.max(0, this.introUntil - Date.now())
            : this.introPaused
              ? this.introRemainingMs
            : undefined,
          paused: this.paused,
          news:
            this.phase === "deal" || this.phase === "intro"
              ? ""
              : this.describe(g?.news),
          winner: g?.winner,
          winners: this.phase === "end" ? g?.winners() : undefined,
          verdict: g?.lastVerdict
            ? {
                seq: g.lastVerdict.seq,
                specialNews: g.lastVerdict.specialNews && this.describe(g.lastVerdict.specialNews),
                kind: g.lastVerdict.kind,
                round: g.lastVerdict.round,
                targetName: g.lastVerdict.targetId
                  ? this.describe(g.lastVerdict.targetId)
                  : undefined,
                // Whoever falls keeps their role secret until the game is over.
                targetRole:
                  g.phase === "end" && g.lastVerdict.targetId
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
          info: g && !gm && !this.dealUntil && !this.dealPaused ? this.describe(this.met(live?.roles[p.id]) ? g.info(p.id) : "") : "",
          history: reveal ?? (gm && g ? this.gmHistory(g) : undefined),
          targets,
          voteProgress,
          runoff: g?.runoff,
          canChat: !away &&
            (g?.powers.silenced !== p.id || this.phase === "end") &&
            !this.dealUntil &&
            !this.dealPaused &&
            !this.introUntil &&
            !this.introPaused &&
            (this.phase === "night"
              ? gm || (wolf && alive && !this.asleep(p.id))
              : !["dawn", "hunt"].includes(this.phase) && (alive || this.phase === "end")),
          chat: away ? [] : this.chat.filter((c) => !c.secret || gm || (wolf && alive)),
          people: this.all.map((a) => ({
            id: a.id,
            name: a.name,
            online: !!a.ws || a.bot,
            bot: a.bot,
            level: a.member?.level,
            picture: a === this.gm ? a.picture : undefined,
            ready: a.ready,
            dead: dead.has(a.id),
            fate: g?.fate[a.id],
            opened:
              (this.dealUntil || this.dealPaused) && (gm || a === p)
                ? this.opened.has(a.id)
                : undefined,
            accepted:
              (this.dealUntil || this.dealPaused) && (gm || a === p)
                ? this.accepted.has(a.id)
                : undefined,
            role: this.dealUntil || this.dealPaused
              ? gm || (a === p && this.opened.has(p.id))
                ? g?.roles[a.id]
                : undefined
              : gm ||
                  a === p ||
                  (g?.phase === "end" && g.winner) ||
                  // Wolves know their pack. The dead stay hidden like everyone else.
                  ghost ||
                  (this.met("vampire") && live?.roles[p.id] === "vampire" && live.roles[a.id] === "vampire") ||
                  (this.met("wolf") && wolf && isWolf(g?.roles[a.id])) ||
                  // Under the original rules the pack also knows its minion.
                  (this.met("wolf") && wolf && live?.original && live.roles[a.id] === "minion")
                ? g?.roles[a.id]
                : undefined,
            choice:
              gm ||
              p === a ||
              // The original pack must agree on one target, so it sees each other's picks.
              (g?.original && this.phase === "night" && wolf && alive && isWolf(g.roles[a.id]))
                ? g?.choices[a.id]
                : undefined,
            locked:
              gm ||
              p === a ||
              (this.phase === "night" && wolf && isWolf(g?.roles[a.id]))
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
    this.tour = undefined;
    this.allLockedSince = 0;
    this.call = 0;
    this.left = {
      deal: 0,
      intro: 0,
      night: this.callSeconds,
      dawn: 10,
      day: daySeconds(this.size),
      vote: 30,
      hunt: 30,
      lobby: 0,
      end: 0,
    }[this.phase];
    this.paused = false;
    this.pausedMs = 0;
    this.deadline = this.left ? Date.now() + this.left * 1000 : 0;
    const g = this.game;
    if (g && this.phase === "night" && g.powers.brew) {
      // Everyone else has finished; only a bot witch still has something to decide.
      const witch = this.players.find((a) => a.bot && (g.targets(a.id).length || g.healable(a.id).length));
      if (witch) {
        if (Math.random() < 0.5) g.heal(witch.id, g.healable(witch.id)[0] ?? "");
        const targets = g.targets(witch.id).filter((t) => t !== "abstain");
        if (targets.length && Math.random() < 0.25)
          g.choose(witch.id, targets[Math.floor(Math.random() * targets.length)]);
      }
    } else if (g && this.phase === "hunt") {
      const hunter = this.players.find((a) => a.bot && a.id === g.shooter);
      const targets = hunter ? g.targets(hunter.id) : [];
      if (hunter) g.choose(hunter.id, targets[Math.floor(Math.random() * targets.length)]);
    } else if (g && ["night", "vote"].includes(this.phase)) {
      const fallen = new Set(g.dead);
      for (const a of this.players.filter((a) => a.bot && !fallen.has(a.id))) {
        if (g.juror(a.id)) (g.powers.jury ??= {})[a.id] = Math.random() < 0.5;
        const options = g.targets(a.id).filter((t) => t !== "abstain");
        if (options.length) {
          const i = Math.floor(Math.random() * options.length);
          g.choose(a.id, options[i]);
          // Bots in an original pack share one target; a human wolf's pick later overrides it.
          const mate = this.packBots(a.id).find((b) => g.choices[b.id]);
          if (mate) g.choose(a.id, g.choices[mate.id]);
          if ((g.doubleHunt(a.id) || (g.roles[a.id] === "cupid" && g.phase === "night")) && options.length > 1) g.choose(a.id, options[(i + 1) % options.length]);
        }
      }
    }
  }
  /** The other living bot wolves, when the rules make the pack agree on one target. */
  packBots(id: string) {
    const g = this.game;
    if (!g?.original || g.phase !== "night" || !isWolf(g.roles[id])) return [];
    const dead = new Set(g.dead);
    return this.players.filter((a) => a.bot && a.id !== id && isWolf(g.roles[a.id]) && !dead.has(a.id));
  }
  /** Take a non-GM player out for good. Mid-game they forfeit and stay as a dead seat until reset. */
  leave(p: Player) {
    this.locked.delete(p.id);
    const g = this.game;
    if (!g) {
      this.release(p);
      this.players = this.players.filter((a) => a !== p);
      if (this.introUntil || this.introPaused) {
        clearTimeout(this.introTimer);
        this.introUntil = 0;
        this.introPaused = false;
        this.introRemainingMs = 0;
        this.rev++;
      }
    } else {
      p.left = true;
      p.token = crypto.randomUUID();
      p.ready = false;
      if (g.forfeit(p.id)) {
        if (g.phase === "end") {
          clearTimeout(this.introTimer);
          this.dealUntil = 0;
          this.dealPaused = false;
          this.dealRemainingMs = 0;
          this.step();
        } else if (
          this.dealUntil &&
          this.players.every((a) => a.bot || a.left || this.accepted.has(a.id))
        )
          this.beginGame();
      }
    }
    p.ws = undefined;
    this.broadcast();
  }
  /** True when every live player with an action has chosen and locked in (bots count as locked, at least one human must act). */
  allLocked() {
    const g = this.game;
    if (this.paused || !g || !["night", "vote", "hunt"].includes(this.phase)) return false;
    // The witch's turn always runs its full time: ending early would show she is still alive.
    if (g.powers.brew) return false;
    // A role with nobody left, or nothing to decide, is only a pause the GM reads out.
    if (this.phase === "night")
      return this.players.every(
        (a) => a.bot || this.asleep(a.id) || !g.targets(a.id).length || (g.choices[a.id] !== undefined && this.locked.has(a.id)),
      );
    if (this.players.some(a => !a.bot && g.juror(a.id) && g.powers.jury?.[a.id] === undefined)) return false;
    const actors = this.players.filter((a) => g.targets(a.id).length > 0);
    return (
      actors.some((a) => !a.bot) &&
      actors.every(
        (a) =>
          a.bot || (g.choices[a.id] !== undefined && this.locked.has(a.id)),
      )
    );
  }
  /** The hunter's shot ends by itself. Every other phase waits for the GM, who has microphones to change on Discord first. */
  get endsItself() {
    return this.phase === "hunt";
  }
  /** The clock ran out and the phase is waiting for the GM. */
  get timeUp() {
    return ["night", "dawn", "day", "vote"].includes(this.phase) && !this.endsItself && !this.left && this.tour === undefined;
  }
  get openingDay() {
    return this.phase === "day" && this.game?.dayNumber === 0;
  }
  /** Moves the role introduction to a step, or ends it when there is none and starts the day's clock afresh. */
  setTour(step?: number) {
    this.tour = step;
    this.introduced = Math.max(this.introduced, step ?? 0);
    this.paused = false;
    this.pausedMs = 0;
    this.left = step === undefined ? daySeconds(this.size) : 0;
    this.deadline = this.left ? Date.now() + this.left * 1000 : 0;
  }
  /** Tonight's calls in order. Under the original rules the witch is always last, once the victims are known. */
  get calls() {
    return nightCalls(this.counts ?? roleCountsFor(this.size, this.deck), this.rules, this.game?.round ?? 1);
  }
  /** The role awake now. */
  get called() {
    if (this.phase !== "night") return undefined;
    return this.game?.powers.brew ? "witch" : this.calls[this.call];
  }
  get callSeconds() {
    return this.called === "wolf" ? 60 : this.called === "witch" ? 20 : 30;
  }
  /** At night only the called role may act. */
  asleep(id: string) {
    return this.phase === "night" && callOf(this.game?.roles[id]) !== this.called;
  }
  /** Whether a role has met its own side yet: that happens when the GM first wakes it, in the introduction or at night. */
  met(role?: Role) {
    const g = this.game, own = callOf(role);
    if (!g || g.phase === "end" || !own || !["wolf", "vampire", "mason", "minion"].includes(own)) return true;
    const introduced = introRoles(this.counts ?? roleCountsFor(this.size, this.deck)).slice(0, this.introduced);
    if (introduced.some((r) => callOf(r) === own)) return true;
    if (g.dayNumber === 0) return false;
    return this.phase !== "night" || g.round > 1 || !!g.powers.brew || this.calls.indexOf(own) <= this.call;
  }
  advance() {
    const upcoming = this.phase === "night" && !this.game!.powers.brew ? this.calls[this.call + 1] : undefined;
    // The original witch wakes inside the game itself, which first settles who was attacked.
    if (upcoming && !(this.rules === "original" && upcoming === "witch")) {
      this.call++;
      this.rev++;
      this.locked.clear();
      this.left = this.callSeconds;
      this.deadline = Date.now() + this.left * 1000;
      return;
    }
    this.game!.next();
    this.step();
  }
  /** The GM sets how many seats the lobby has. Bots that no longer fit leave; people never do. */
  setSize(value: unknown) {
    if (typeof value !== "number" || !Number.isInteger(value)) return;
    const people = this.players.filter((a) => !a.bot).length;
    const size = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, value, people));
    if (size === this.size) return;
    this.size = size;
    this.counts = undefined;
    lifecycleLog("room.resized", { seats: size });
    for (const bot of [...this.players].reverse()) {
      if (this.players.length <= size) break;
      if (bot.bot) this.players = this.players.filter((a) => a !== bot);
    }
  }
  act(p: Player, m: any) {
    const g = this.game;
    if (this.introUntil || this.introPaused) {
      if (p === this.gm && m.type === "skipIntro" && m.rev === this.rev)
        this.deal();
      return;
    }
    if (this.dealUntil || this.dealPaused) {
      if (this.dealPaused) return;
      if (m.rev !== this.rev || Date.now() < this.dealUntil - 21000) return;
      if (p === this.gm) {
        if (m.type === "finishDeal") this.beginGame(m.value === 0);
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
    if (g && m.rev === this.rev) {
      if (m.type === "ackRole") g.powers.notices?.[p.id]?.shift();
      if (!this.paused && typeof m.target === "string" && m.type === "signal") g.signal(p.id, m.target);
      if (!this.paused && m.type === "heal") g.heal(p.id, typeof m.target === "string" ? m.target : "");
      if (!this.paused && m.type === "jury" && g.juror(p.id) && typeof m.value === "boolean")
        (g.powers.jury ??= {})[p.id] = m.value;
      if (p === this.gm && m.type === "recall" && g.powers.exiled) g.powers.recalled = true;
      if (p === this.gm && m.type === "accuse" && typeof m.target === "string") g.accuse(m.target);
    }
    if (m.type === "ready" && !g && p !== this.gm) p.ready = !p.ready;
    if (m.type === "chat" && typeof m.text === "string" && m.text.trim()) {
      if (m.rev !== this.rev || this.away(p)) return;
      const secret = this.phase === "night";
      if (
        (g?.powers.silenced === p.id && this.phase !== "end") ||
        ["dawn", "hunt"].includes(this.phase) ||
        (secret && p !== this.gm && this.asleep(p.id)) ||
        (secret && p !== this.gm && !isWolf(g?.roles[p.id])) ||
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
      (!g.dead.includes(p.id) || g.shooter === p.id) &&
      ["night", "vote", "hunt"].includes(this.phase) &&
      !this.asleep(p.id) &&
      g.targets(p.id).includes(m.target)
    ) {
      g.choose(p.id, m.target);
      this.locked.delete(p.id);
      // A cub's revenge allows two targets, so bots only step in line once a third would spoil the hunt.
      const bots = this.packBots(p.id);
      const dead = new Set(g.dead);
      const picks = new Set(
        this.players.filter((a) => !dead.has(a.id) && isWolf(g.roles[a.id])).map((a) => g.choices[a.id]).filter(Boolean),
      );
      if (!g.powers.revenge || picks.size > 2) for (const bot of bots) g.choose(bot.id, m.target);
    }
    if (
      m.type === "lock" &&
      g &&
      m.rev === this.rev &&
      !this.paused &&
      p !== this.gm &&
      (!g.dead.includes(p.id) || g.shooter === p.id) &&
      ["night", "vote", "hunt"].includes(this.phase) &&
      !this.asleep(p.id) &&
      (g.phase !== "night" || g.roles[p.id] !== "cupid" || !!g.powers.cupidFirst) &&
      g.choices[p.id] !== undefined &&
      !g.powers.looked?.includes(p.id)
    ) {
      if (m.value === false) this.locked.delete(p.id);
      else {
        this.locked.add(p.id);
        if (g.phase === "night") g.look(p.id);
      }
    }
    if (p === this.gm && this.rev === m.rev) {
      if (!g && m.type === "roleCount" && ROLES.includes(m.target) && Number.isInteger(m.value)) {
        const r = m.target as Role;
        const counts = this.counts ?? roleCountsFor(this.size, this.deck);
        if (m.value < 0 || m.value > this.size || m.value === counts[r]) return;
        this.counts = { ...counts, [r]: m.value };
        for (const a of this.players) a.ready = a.bot;
        this.rev++;
      }
      if (!g && m.type === "transfer") {
        const index = this.players.findIndex(a => a.id === m.target && !a.bot && a.ws);
        if (index < 0) return;
        this.gm = this.players[index];
        this.unlink(this.gm);
        this.link(p, p.ws?.data.member);
        this.players[index] = p;
        this.gm.ready = p.ready = false;
        this.rev++;
      }
      if (!g && m.type === "deck" && Number.isInteger(m.value) && decks[m.value] && (m.value !== this.deck || this.counts)) {
        this.deck = m.value;
        this.counts = undefined;
        for (const a of this.players) a.ready = a.bot;
        this.rev++;
      }
      if (!g && m.type === "rules" && ["original", "classic"].includes(m.target) && m.target !== this.rules) {
        this.rules = m.target;
        for (const a of this.players) a.ready = a.bot;
        this.rev++;
      }
      if (!g && m.type === "bots")
        while (this.players.length < this.size)
          this.players.push(make("BOT " + (this.players.length + 1), true));
      if (!g && m.type === "size" && !this.introUntil && !this.introPaused)
        this.setSize(m.value);
      if (!g && m.type === "remove")
        this.players = this.players.filter((a) => {
          if (a.id !== m.target) return true;
          this.release(a);
          a.ws?.close(4001);
          a.ws = undefined;
          return false;
        });
      if (
        !g &&
        m.type === "start" &&
        !deckError(this.counts ?? roleCountsFor(this.size, this.deck), this.size) &&
        this.players.length === this.size &&
        this.players.every((a) => a.ready && (a.bot || a.ws))
      ) {
        this.rev++;
        this.introPaused = false;
        this.introRemainingMs = 0;
        this.introUntil = Date.now() + 7000;
        this.introTimer = setTimeout(() => this.deal(), 7000);
      }
      if (g && g.phase !== "end") {
        if (m.type === "tour" && this.openingDay) {
          const steps = introRoles(this.counts ?? roleCountsFor(this.size, this.deck)).length + 2;
          if (Number.isInteger(m.value) && m.value >= 0 && m.value < steps) this.setTour(m.value);
          else if (m.value === undefined && this.tour !== undefined) this.setTour();
        }
        if (m.type === "pause" && this.tour === undefined) this.setPaused(!this.paused);
        if (m.type === "extend" && this.tour === undefined) {
          if (this.paused) {
            this.pausedMs = (this.pausedMs || this.left * 1000) + 30000;
            this.left = Math.ceil(this.pausedMs / 1000);
          } else {
            this.deadline = (this.deadline || Date.now()) + 30000;
            this.left = Math.ceil((this.deadline - Date.now()) / 1000);
          }
        }
        if (m.type === "next" && !this.paused) this.advance();
      }
      if (g?.phase === "end" && m.type === "reset") {
        this.game = undefined;
        this.chat = [];
        for (const a of this.players) if (a.left) this.release(a);
        this.players = this.players.filter((a) => !a.left);
        for (const a of this.players) a.ready = a.bot;
        this.step();
      }
    }
    this.broadcast();
  }
}
const restoreStartedAt = Date.now();
let restoredCount = 0;
let expiredCount = 0;
let failedCount = 0;
for (const snapshot of roomPersistence.loadAll()) {
  if (snapshot.emptySince && restoreStartedAt - snapshot.emptySince > 1_800_000) {
    roomPersistence.delete(snapshot.code);
    expiredCount++;
    continue;
  }
  // A room this build cannot read stays on disk for an operator or a newer build to look at.
  try {
    const room = Room.restore(snapshot, restoreStartedAt);
    rooms.set(room.code, room);
    room.persist(restoreStartedAt);
    restoredCount++;
  } catch (error) {
    failedCount++;
    lifecycleLog("rooms.restore_failed", {
      reason: error instanceof Error ? error.message : "unknown",
    });
  }
}
if (restoredCount || expiredCount || failedCount)
  lifecycleLog("rooms.restored", {
    rooms: restoredCount,
    expired: expiredCount,
    failed: failedCount,
  });

function seatOf(member: string) {
  for (const room of rooms.values()) {
    const seat = room.players.find((a) => a.member?.id === member);
    if (seat) return { room, seat };
  }
}
/** Ends every way back into the account's seats from the browser: open pages close, and their saved tokens stop working. */
function signedOut(member: string) {
  for (const room of rooms.values()) {
    const seats = room.all.filter((a) => !a.left && (a.owner ?? a.member?.id) === member);
    for (const seat of seats) {
      room.unlink(seat);
      seat.owner = member;
      seat.signedOut = true;
      seat.token = crypto.randomUUID();
      seat.picture = undefined;
      seat.ws?.close(4001);
    }
    if (seats.length) room.broadcast();
  }
  for (const ws of sockets) if (ws.data.member?.id === member) ws.data.member = undefined;
}

async function saveResult(store: Members, result: MatchResult) {
  await store.record(result);
  roomPersistence.acknowledgeResult(result.match);

  // Refresh the seated players together, then broadcast each affected room once.
  const changed = new Set<Room>();
  const updates = await Promise.allSettled(result.players.map(async ({ member, won }) => {
    const held = seatOf(member);
    if (!held) return;
    const fresh = await store.member(member);
    if (!fresh || held.seat.member?.id !== member) return;
    held.seat.member = fresh;
    if (held.room.reopened === result.match) held.seat.earned = matchXP(won);
    changed.add(held.room);
  }));
  for (const room of changed) room.broadcast();
  if (updates.some((update) => update.status === "rejected")) lifecycleLog("members.refresh_failed");
}

/** Moves finished games from the local queue to PostgreSQL. What fails stays queued for the next try. */
let flushing = false;
async function flushResults() {
  if (flushing || !members?.ready) return;
  flushing = true;
  try {
    // Matches can share members. Finish one match before reading XP for the next.
    const store = members;
    const pending = roomPersistence.pendingResults();
    await pending.reduce(
      (previous, result) => previous.then(() => saveResult(store, result)),
      Promise.resolve(),
    );
  } catch {
    lifecycleLog("members.record_failed");
  } finally {
    flushing = false;
  }
}
const resultTimer = setInterval(() => void flushResults(), 15_000);
if (missing.length) lifecycleLog("discord.config_incomplete", { missing: missing.join(", ") });
void members?.start(lifecycleLog).then(flushResults);

const roomTicker = setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    r.persistTimerProgress(now);
    if (!r.all.some((a) => a.ws)) {
      if (!r.emptySince) {
        r.emptySince = now;
        r.persist(now);
      }
      else if (now - r.emptySince > 1_800_000) {
        r.close();
      }
      continue;
    }
    if (r.emptySince) {
      r.emptySince = 0;
      r.persist(now);
    }
    if (r.endsItself && r.allLocked()) {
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
      if (r.endsItself) r.advance();
      else r.left = r.deadline = 0;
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
const server = Bun.serve<SocketData>({
  port: Number(process.env.PORT || 3210),
  hostname: process.env.HOST || "127.0.0.1",
  async fetch(req, s) {
    if (shuttingDown)
      return new Response("Server shutting down", {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Connection": "close",
          "Retry-After": "5",
        },
      });
    const u = new URL(req.url);
    if (u.pathname === "/werewolf") {
      return new Response(null, {
        status: 308,
        headers: { Location: "/werewolf/" + u.search },
      });
    }
    const mounted = u.pathname.startsWith("/werewolf/");
    const path = mounted ? u.pathname.slice("/werewolf".length) : u.pathname;
    // Liveness for uptime checks and the container's own health check: no room data.
    if (path === "/health")
      return Response.json(
        { ok: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    const origin = req.headers.get("origin");
    // TLS terminates at the proxy. Keep the request host for same-origin checks.
    if (req.headers.get("x-forwarded-proto") === "https") u.protocol = "https:";
    const expectedOrigin = publicOrigin ?? u.origin;
    // Say why: a refused upgrade used to look like a missing route and cost an evening of hunting.
    const member = path === "/ws" && origin === expectedOrigin ? await auth?.identify(req.headers) : undefined;
    if (path === "/ws" && origin !== expectedOrigin)
      return new Response(
        "WebSocket refused: the page must be served from " +
          expectedOrigin +
          ". Behind a TLS proxy send X-Forwarded-Proto: https, or set PUBLIC_ORIGIN.",
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    if (
      path === "/ws" &&
      origin === expectedOrigin &&
      s.upgrade(req, {
        data: {
          clientIP: resolveClientIP(
            s.requestIP(req)?.address,
            req.headers.get("x-forwarded-for"),
            trustedProxies,
          ),
          member,
          cookie: auth && !member ? (req.headers.get("cookie") ?? undefined) : undefined,
        },
      })
    )
      return;
    if (path.startsWith("/discord/"))
      return auth
        ? auth.route(req, path, mounted ? "/werewolf/" : "/", signedOut)
        : path === "/discord/me" ? account({ login: false }) : new Response("Not found", { status: 404 });
    if (path === "/" || /^\/(assets\/(?:voices\/)?[\w.-]+|forest\.webp)$/.test(path)) {
      const file = Bun.file("dist" + (path === "/" ? "/index.html" : path));
      if (await file.exists()) {
        const immutableBundle =
          /^\/assets\/(?:main|chunk)-[a-z0-9]+\.(?:js|css)$/i.test(path);
        const headers = {
          "Cache-Control":
            path === "/"
              ? "no-cache, no-store, must-revalidate"
              : immutableBundle
                ? "public, max-age=31536000, immutable"
                : "public, max-age=0, must-revalidate",
        };
        if (path !== "/") return new Response(file, { headers });
        // Link previews need absolute URLs, so the page learns its own address here.
        const site = expectedOrigin + (mounted ? "/werewolf/" : "/");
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
    open(ws) {
      sockets.add(ws);
      if (shuttingDown) ws.close(1012, "Service restart");
    },
    message: function receive(ws, raw) {
      if (shuttingDown) {
        ws.close(1012, "Service restart");
        return;
      }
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
                size: room.size,
                activeHere: !!match.ws,
              });
            }
            ws.send(JSON.stringify({ type: "probeResult", rooms: live }));
            return;
          }
          const name = String(m.name || "")
            .trim()
            .slice(0, 20);
          // With sign-in set up, a new seat needs an account. Returning to a seat needs only its token.
          if (auth && !ws.data.member && m.type !== "resume") {
            const { cookie } = ws.data;
            if (!cookie) return fail("ต้องเข้าสู่ระบบด้วย Discord ก่อน ถ้าเข้าแล้วให้รีเฟรชหน้านี้");
            ws.data.cookie = undefined;
            void auth.identify(new Headers({ cookie })).then((member) => {
              ws.data.member = member;
              receive(ws, raw);
            });
            return;
          }
          if (m.type === "create" && name) {
            let evict: [string, Room] | undefined;
            if (rooms.size >= 32) {
              for (const [code, old] of rooms) {
                if (
                  !old.all.some((player) => player.ws) &&
                  old.emptySince &&
                  now - old.emptySince > 60_000
                ) {
                  evict = [code, old];
                  break;
                }
              }
            }
            if (rooms.size >= 32 && !evict)
              return fail("ห้องเต็ม กรุณาลองอีกครั้ง");
            if (!creationQuota.consume(ws.data.clientIP ?? "unknown", now))
              return fail("สร้างห้องถี่เกินไป กรุณาลองใหม่ภายหลัง");
            if (evict) {
              const [code, old] = evict;
              if (
                rooms.get(code) !== old ||
                old.all.some((player) => player.ws)
              )
                return fail("ห้องเต็ม กรุณาลองอีกครั้ง");
              old.close();
            }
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
              p.ws?.close(4003);
            } else if (m.type === "join" && name) {
              const account = ws.data.member?.id;
              p = account ? r.all.find((a) => a.signedOut && !a.left && a.owner === account) : undefined;
            } else return fail("กรุณาใส่ชื่อ");
            if (p) p.signedOut = undefined;
            else {
              if (r.game || r.players.length >= r.size)
                return fail("ห้องเต็มหรือเกมเริ่มแล้ว");
              if (r.all.some((a) => a.name === name))
                return fail("มีคนใช้ชื่อนี้แล้ว");
              p = make(name);
              r.players.push(p);
            }
          }
          ws.data = { ...ws.data, room: r, p };
          p.ws = ws;
          p.picture = ws.data.member?.image ?? p.picture;
          r.link(p, ws.data.member);
          p.owner = p.member?.id ?? p.owner ?? ws.data.member?.id;
          if (m.type !== "create" && p === r.gm)
            r.resumeTransitionTimers();
          if (m.type === "create")
            lifecycleLog("room.created", { seats: r.size });
          else if (m.type === "join")
            lifecycleLog("room.joined", { players: r.players.length });
          else if (m.type === "resume")
            lifecycleLog("room.resumed", { players: r.players.length });
          r.broadcast();
          return;
        }
        if (p.ws !== ws) return;
        // Not part of the game's own moves: the GM needs it in every phase, the deal included.
        if (m.type === "mic") return r.mic(p, m);
        if (m.type === "leave") {
          if (p === r.gm) {
            r.close();
            for (const a of r.all) a.ws?.close(4001);
          } else {
            r.leave(p);
            ws.close(4001);
          }
          return;
        }
        if (
          [
            "ready",
            "chat",
            "choose",
            "lock",
            "bots",
            "size",
            "roleCount", "signal", "accuse", "jury", "recall", "ackRole", "heal", "rules",
            "transfer",
            "deck",
            "remove",
            "start",
            "skipIntro",
            "flip",
            "ack",
            "finishDeal",
            "pause",
            "extend",
            "tour",
            "next",
            "reset",
          ].includes(m.type)
        )
          r.act(p, m);
      } catch {
        fail("ทำรายการไม่ได้");
      }
    },
    close(ws, code) {
      sockets.delete(ws);
      lifecycleLog("socket.disconnected", { code });
      if (shuttingDown) return;
      const { room: r, p } = ws.data;
      if (r && p && p.ws === ws) {
        if (rooms.get(r.code) !== r) return;
        p.ws = undefined;
        if (p === r.gm) {
          r.pauseTransitionTimers();
          if (r.left) r.setPaused(true);
        }
        r.broadcast();
      }
    },
  },
});
const SHUTDOWN_TIMEOUT_MS = 8000;
function lifecycleLog(
  event: string,
  fields: Record<string, string | number | boolean> = {},
) {
  console.log(JSON.stringify({ event, ...fields }));
}

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(roomTicker);
  clearInterval(resultTimer);
  const activeRooms = [...rooms.values()];
  const shutdownAt = Date.now();
  for (const room of activeRooms) {
    clearTimeout(room.introTimer);
    if (!room.emptySince) room.emptySince = shutdownAt;
    room.persist(shutdownAt);
  }

  lifecycleLog("server.shutdown_started", {
    signal,
    rooms: activeRooms.length,
    sockets: sockets.size,
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
  });

  const stopAccepting = server.stop(false);
  for (const socket of sockets) socket.close(1012, "Service restart");
  const drain = Promise.allSettled([stopAccepting]);
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const outcome = await Promise.race([
    drain.then((results) => ({ timedOut: false as const, results })),
    new Promise<{ timedOut: true }>((resolve) => {
      timeoutHandle = setTimeout(
        () => resolve({ timedOut: true }),
        SHUTDOWN_TIMEOUT_MS,
      );
    }),
  ]);
  if (timeoutHandle) clearTimeout(timeoutHandle);

  if (outcome.timedOut) {
    lifecycleLog("server.shutdown_timeout", {
      signal,
      pendingSockets: sockets.size,
      rooms: activeRooms.length,
    });
    for (const socket of sockets) socket.terminate();
    await Promise.race([
      server.stop(true),
      new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    ]);
  }

  const failedDrains = outcome.timedOut
    ? undefined
    : outcome.results.filter((result) => result.status === "rejected").length;
  rooms.clear();
  await Promise.race([members?.close().catch(() => {}), Bun.sleep(1000)]);
  roomPersistence.close();
  lifecycleLog("server.shutdown_complete", {
    signal,
    forced: outcome.timedOut,
    failedDrains: failedDrains ?? 0,
  });
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
lifecycleLog("server.listening", {
  port: Number(process.env.PORT || 3210),
  discordLogin: !!auth,
  discordMicrophones: !!microphones,
});
