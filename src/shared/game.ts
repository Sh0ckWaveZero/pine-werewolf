import { MAX_PLAYERS, MIN_PLAYERS, ROLES, roleCountsFor, type Role } from './roles';
export type { Role } from './roles';
export type Phase = 'night' | 'dawn' | 'day' | 'vote' | 'end';

export type VerdictKind =
  | 'dawn_kill'
  | 'dawn_safe'
  | 'vote_exile'
  | 'vote_none';

export type Verdict = {
  seq: number;
  kind: VerdictKind;
  round: number;
  targetId?: string;
  tiedIds?: string[];
  /** The top choice got half the ballots or fewer, so nobody was exiled. */
  noMajority?: boolean;
  tally?: { id: string; votes: number }[];
  abstainCount?: number;
  winner?: string;
};

export type NightRecord = {
  /** Every wolf alive that night; a missing target means they did not choose. */
  wolves: { id: string; target?: string }[];
  doctor?: { id: string; target?: string };
  seer?: { id: string; target?: string; wolf?: boolean };
  killed?: string;
  /** The doctor protected the wolves' target. */
  saved?: boolean;
  /** The wolves split their votes, so nobody was bitten. */
  tie?: string[];
  /** Night 1 under the introduction rule: wolves meet, nobody acts. */
  quiet?: boolean;
};
export type VoteRecord = {
  votes: { id: string; target: string }[];
  abstained: string[];
  /** Alive players who cast nothing before the deadline. */
  skipped: string[];
  exiled?: string;
  tied?: string[];
  /** The top choice got half the ballots or fewer, so nobody was exiled. */
  noMajority?: boolean;
};
export type RoundRecord = {
  round: number;
  /** The vote played on day one, before night 1. */
  opening?: boolean;
  night?: NightRecord;
  vote?: VoteRecord;
  /** Players who quit during this round. */
  left?: string[];
};

export type GameSnapshot = {
  version: 1;
  playerIds: string[];
  roles: Record<string, Role>;
  phase: Phase;
  round: number;
  dead: string[];
  fate: Record<string, 'wolf' | 'vote' | 'left'>;
  choices: Record<string, string>;
  news: string;
  winner: string;
  lastVerdict?: Verdict;
  history: RoundRecord[];
  seerInfo: Record<string, string>;
  verdictSeq: number;
  openingDay: boolean;
  quietFirstNight: boolean;
  lastProtected?: string;
};

/** One round of `Game.history` with player ids resolved to names, for the GM during a game and for everybody once it ends. */
export type GmRound = {
  round: number;
  opening?: boolean;
  night?: {
    wolves: { name: string; target?: string }[];
    doctor?: { name: string; target?: string };
    seer?: { name: string; target?: string; wolf?: boolean };
    killed?: { name: string; role: string };
    saved?: boolean;
    tie?: string[];
    quiet?: boolean;
  };
  vote?: {
    votes: { name: string; target: string }[];
    abstained: string[];
    skipped: string[];
    exiled?: { name: string; role: string };
    tied?: string[];
    noMajority?: boolean;
  };
  left?: string[];
};

const ABSTAIN = 'abstain';

/** Server-authoritative rules for a table of six to twelve players. */
export class Game {
  readonly roles: Record<string, Role>;
  phase: Phase = 'night';
  round = 1;
  dead: string[] = [];
  /** How each dead player left the game: night attack or village vote. */
  fate: Record<string, 'wolf' | 'vote' | 'left'> = {};
  choices: Record<string, string> = {};
  news = 'เกมเริ่มแล้ว กลางคืนมาเยือน';
  winner = '';
  lastVerdict?: Verdict;
  history: RoundRecord[] = [];

  private readonly playerIds: string[];
  private readonly seerInfo: Record<string, string> = {};
  private verdictSeq = 0;

  /** True until the first vote ends: the game opens with a day, then night 1 follows. */
  private openingDay = false;
  /** Night 1 is an introduction night: wolves meet, nobody acts and nobody dies. */
  private readonly quietFirstNight: boolean;
  /** The doctor may not protect the same player on two nights in a row. */
  private lastProtected: string | undefined;

  constructor(ids: string[], options: { openingDay?: boolean; quietFirstNight?: boolean } = {}) {
    if (ids.length < MIN_PLAYERS || ids.length > MAX_PLAYERS) {
      throw new Error(`เกมนี้เล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    }
    if (ids.some((id) => typeof id !== 'string' || id.trim() === '') || new Set(ids).size !== ids.length) {
      throw new Error('รหัสผู้เล่นต้องไม่ว่างและห้ามซ้ำกัน');
    }

    this.playerIds = [...ids];
    const counts = roleCountsFor(ids.length);
    const rolePool = ROLES.flatMap(role => Array<Role>(counts[role]).fill(role));
    this.shuffle(rolePool);
    this.roles = Object.fromEntries(ids.map((id, index) => [id, rolePool[index]])) as Record<string, Role>;
    this.openingDay = options.openingDay ?? false;
    this.quietFirstNight = options.quietFirstNight ?? false;
    if (this.quietFirstNight && !this.openingDay) this.news = 'คืนแรก หมาป่ารู้จักกัน ยังไม่มีใครลงมือ';
    if (this.openingDay) {
      this.phase = 'day';
      this.news = 'เกมเริ่มแล้ว ช่วงกลางวันแรกเริ่มขึ้น';
    }
    this.history = this.openingDay ? [{ round: 1, opening: true }] : [{ round: 1 }];
  }

  snapshot(): GameSnapshot {
    return structuredClone({
      version: 1 as const,
      playerIds: this.playerIds,
      roles: this.roles,
      phase: this.phase,
      round: this.round,
      dead: this.dead,
      fate: this.fate,
      choices: this.choices,
      news: this.news,
      winner: this.winner,
      lastVerdict: this.lastVerdict,
      history: this.history,
      seerInfo: this.seerInfo,
      verdictSeq: this.verdictSeq,
      openingDay: this.openingDay,
      quietFirstNight: this.quietFirstNight,
      lastProtected: this.lastProtected,
    });
  }

  static restore(snapshot: GameSnapshot): Game {
    if (
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.playerIds) ||
      !Array.isArray(snapshot.dead) ||
      !Array.isArray(snapshot.history) ||
      !snapshot.roles ||
      !snapshot.choices ||
      !snapshot.fate ||
      !snapshot.seerInfo ||
      !['night', 'dawn', 'day', 'vote', 'end'].includes(snapshot.phase) ||
      !Number.isInteger(snapshot.round) ||
      snapshot.round < 1
    ) {
      throw new Error('Invalid saved game');
    }
    const game = new Game(snapshot.playerIds, {
      openingDay: snapshot.openingDay,
      quietFirstNight: snapshot.quietFirstNight,
    });
    const ids = new Set(snapshot.playerIds);
    if (
      Object.keys(snapshot.roles).length !== ids.size ||
      Object.keys(snapshot.roles).some(
        (id) => !ids.has(id) || !ROLES.includes(snapshot.roles[id]),
      )
    ) {
      throw new Error('Invalid saved roles');
    }
    Object.assign(game.roles, snapshot.roles);
    game.phase = snapshot.phase;
    game.round = snapshot.round;
    game.dead = [...snapshot.dead];
    game.fate = { ...snapshot.fate };
    game.choices = { ...snapshot.choices };
    game.news = snapshot.news;
    game.winner = snapshot.winner;
    game.lastVerdict = snapshot.lastVerdict
      ? structuredClone(snapshot.lastVerdict)
      : undefined;
    game.history = structuredClone(snapshot.history);
    Object.assign(game.seerInfo, snapshot.seerInfo);
    game.verdictSeq = snapshot.verdictSeq;
    game.openingDay = snapshot.openingDay;
    game.lastProtected = snapshot.lastProtected;
    return game;
  }

  /** True during the first night when the introduction rule is on. */
  get quietNight(): boolean {
    return this.quietFirstNight && this.round === 1 && this.phase === 'night';
  }

  /** Valid targets for this player's current action. */
  targets(id: string): string[] {
    if (!this.roles[id] || this.dead.includes(id) || this.phase === 'end') return [];
    const alive = this.alivePlayers();

    if (this.phase === 'night') {
      if (this.quietNight) return [];
      switch (this.roles[id]) {
        case 'wolf':
          return alive.filter((target) => this.roles[target] !== 'wolf');
        case 'seer':
          return alive.filter((target) => target !== id);
        case 'doctor':
          return alive.filter((target) => target !== id && target !== this.lastProtected);
        default:
          return [];
      }
    }

    if (this.phase === 'vote') {
      const candidates = alive.filter((target) =>
        target !== id,
      );
      return [...candidates, ABSTAIN];
    }

    return [];
  }

  /** Record or replace a player's current action. */
  choose(id: string, target: string): void {
    if (!this.roles[id]) throw new Error('ไม่พบผู้เล่นนี้');
    if (!this.targets(id).includes(target)) {
      throw new Error('ผู้เล่นนี้เลือกเป้าหมายดังกล่าวไม่ได้ในช่วงนี้');
    }
    this.choices[id] = target;
  }

  /** Advance the game one public stage, resolving actions at the server. */
  next(): void {
    if (this.phase === 'end') return;

    switch (this.phase) {
      case 'night':
        this.resolveNight();
        this.phase = 'dawn';
        if (this.checkWinner() && this.lastVerdict) {
          this.lastVerdict.winner = this.winner;
        }
        break;
      case 'dawn':
        this.phase = 'day';
        this.choices = {};
        break;
      case 'day':
        this.phase = 'vote';
        this.choices = {};
        break;
      case 'vote':
        this.resolveVote();
        break;
    }
  }

  /** A player who quits mid-game is out for good; returns false if there was nothing to do. */
  forfeit(id: string): boolean {
    if (!this.roles[id] || this.dead.includes(id) || this.phase === 'end') return false;
    this.dead.push(id);
    this.fate[id] = 'left';
    delete this.choices[id];
    const record = this.currentRound();
    if (!record.left) record.left = [];
    record.left.push(id);
    this.news = `${id} ออกจากเกม`;
    this.checkWinner();
    return true;
  }

  /** The latest private result for the seer; all other roles receive no result. */
  info(id: string): string {
    if (this.roles[id] !== 'seer') return '';
    return this.seerInfo[id] ?? '';
  }

  /** The history record for the current moment, created on demand. */
  private currentRound(): RoundRecord {
    // The opening record exists from the constructor until the opening vote ends.
    if (this.openingDay) return this.history[0];
    const last = this.history[this.history.length - 1];
    if (!last.opening && last.round === this.round) return last;
    const record: RoundRecord = { round: this.round };
    this.history.push(record);
    return record;
  }

  private resolveNight(): void {
    const alive = this.alivePlayers();
    const living = new Set(alive);
    const wolfVotes = alive
      .filter((id) => this.roles[id] === 'wolf')
      .map((id) => this.choices[id])
      .filter((target): target is string => Boolean(target) && living.has(target) && this.roles[target] !== 'wolf');
    const killTarget = this.uniqueTopTarget(wolfVotes);

    const doctorId = alive.find((id) => this.roles[id] === 'doctor');
    const protectedTarget = doctorId ? this.choices[doctorId] ?? '' : '';
    this.lastProtected = protectedTarget || undefined;

    const seerId = alive.find((id) => this.roles[id] === 'seer');
    const inspectedTarget = seerId ? this.choices[seerId] : undefined;
    if (seerId && inspectedTarget && alive.includes(inspectedTarget)) {
      this.seerInfo[seerId] = `${inspectedTarget}: ${this.roles[inspectedTarget] === 'wolf' ? 'เป็นหมาป่า' : 'ไม่ใช่หมาป่า'}`;
    }

    const killed = Boolean(killTarget && killTarget !== protectedTarget);
    if (killed && killTarget) {
      this.dead.push(killTarget);
      this.fate[killTarget] = 'wolf';
      this.news = `เมื่อคืน ${killTarget} ถูกหมาป่าล่า`;
    } else {
      this.news = 'คืนที่ผ่านมาสงบสุข · ไม่มีใครตาย';
    }
    this.lastVerdict = {
      seq: ++this.verdictSeq,
      kind: killed ? 'dawn_kill' : 'dawn_safe',
      round: this.round,
      targetId: killed ? killTarget : undefined,
    };

    let nightRecord: NightRecord;
    if (this.quietNight) {
      nightRecord = { wolves: [], quiet: true };
    } else {
      nightRecord = {
        wolves: alive
          .filter((id) => this.roles[id] === 'wolf')
          .map((id) => {
            const target = this.choices[id];
            return target === undefined ? { id } : { id, target };
          }),
      };
      if (doctorId) {
        const target = this.choices[doctorId];
        nightRecord.doctor = target === undefined ? { id: doctorId } : { id: doctorId, target };
      }
      if (seerId) {
        // A target who left mid-night gives the seer no answer, so none is recorded.
        nightRecord.seer = inspectedTarget === undefined
          ? { id: seerId }
          : alive.includes(inspectedTarget)
            ? { id: seerId, target: inspectedTarget, wolf: this.roles[inspectedTarget] === 'wolf' }
            : { id: seerId, target: inspectedTarget };
      }
      if (killed && killTarget) nightRecord.killed = killTarget;
      if (killTarget && killTarget === protectedTarget) nightRecord.saved = true;
      const tieTargets: string[] = [];
      if (!killTarget && wolfVotes.length > 0) {
        const tally = new Map<string, number>();
        for (const target of wolfVotes) tally.set(target, (tally.get(target) ?? 0) + 1);
        let highScore = 0;
        for (const [target, score] of tally) {
          if (score > highScore) {
            highScore = score;
            tieTargets.length = 0;
            tieTargets.push(target);
          } else if (score === highScore) {
            tieTargets.push(target);
          }
        }
      }
      if (tieTargets.length >= 2) nightRecord.tie = tieTargets;
    }
    this.currentRound().night = nightRecord;
    this.choices = {};
  }

  private resolveVote(): void {
    const alive = this.alivePlayers();
    const abstainCount = alive.filter((id) => this.choices[id] === ABSTAIN).length;
    const living = new Set(alive);
    const votes = Object.entries(this.choices)
      .filter(([voter, target]) => living.has(voter) && target !== ABSTAIN && living.has(target));
    const tallyMap = new Map<string, number>();
    for (const [, target] of votes) tallyMap.set(target, (tallyMap.get(target) ?? 0) + 1);
    const tally = [...tallyMap.entries()]
      .map(([id, votesCount]) => ({ id, votes: votesCount }))
      .sort((a, b) => b.votes - a.votes);

    let leaders: string[] = [];
    let highScore = 0;
    for (const [target, score] of tallyMap) {
      if (score > highScore) {
        highScore = score;
        leaders = [target];
      } else if (score === highScore) {
        leaders.push(target);
      }
    }

    const voteRound = this.round;
    // A player is exiled only with more than half of the ballots cast (abstentions do not count).
    const majority = leaders.length === 1 && highScore * 2 > votes.length;
    if (majority) {
      const expelled = leaders[0];
      this.dead.push(expelled);
      this.fate[expelled] = 'vote';
      this.news = `หมู่บ้านลงมติขับ ${expelled} ออกจากเกม`;
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_exile',
        round: voteRound,
        targetId: expelled,
        tally,
        abstainCount,
      };
    } else {
      // A tie, no votes, or a top choice without a majority means nobody is voted out.
      const tied = leaders.length > 1;
      const noMajority = leaders.length === 1;
      this.news = tied
        ? `คะแนนเสมอกัน (${leaders.join(', ')}) ไม่มีใครถูกขับออก`
        : noMajority
          ? 'เสียงไม่ถึงครึ่ง · ไม่มีใครถูกขับออก'
          : 'ยังไม่มีใครถูกขับออก';
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_none',
        round: voteRound,
        tiedIds: tied ? [...leaders] : undefined,
        noMajority: noMajority || undefined,
        tally,
        abstainCount,
      };
    }

    const voteRecord: VoteRecord = {
      // Keep a ballot even when its target left mid-vote; the tally above ignores it.
      votes: alive.flatMap((id) => {
        const target = this.choices[id];
        return target !== undefined && target !== ABSTAIN ? [{ id, target }] : [];
      }),
      abstained: alive.filter((id) => this.choices[id] === ABSTAIN),
      skipped: alive.filter((id) => this.choices[id] === undefined),
    };
    if (majority) voteRecord.exiled = leaders[0];
    else if (leaders.length > 1) voteRecord.tied = [...leaders];
    else if (leaders.length === 1) voteRecord.noMajority = true;
    this.currentRound().vote = voteRecord;
    this.choices = {};

    if (this.checkWinner()) {
      if (this.lastVerdict) this.lastVerdict.winner = this.winner;
      return;
    }
    if (this.openingDay) this.openingDay = false;
    else this.round += 1;
    this.phase = 'night';
  }

  private checkWinner(): boolean {
    const alive = this.alivePlayers();
    const wolves = alive.filter((id) => this.roles[id] === 'wolf').length;
    const villagers = alive.length - wolves;

    if (wolves === 0) {
      this.winner = 'villagers';
    } else if (wolves >= villagers) {
      this.winner = 'wolves';
    } else {
      return false;
    }

    this.phase = 'end';
    return true;
  }

  private alivePlayers(): string[] {
    const dead = new Set(this.dead);
    return this.playerIds.filter((id) => !dead.has(id));
  }

  private uniqueTopTarget(targets: string[]): string | undefined {
    const tally = new Map<string, number>();
    for (const target of targets) tally.set(target, (tally.get(target) ?? 0) + 1);
    let winner: string | undefined;
    let highScore = 0;
    let tied = false;
    for (const [target, score] of tally) {
      if (score > highScore) {
        winner = target;
        highScore = score;
        tied = false;
      } else if (score === highScore) {
        tied = true;
      }
    }
    return tied ? undefined : winner;
  }

  private shuffle<T>(items: T[]): void {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
    }
  }
}
