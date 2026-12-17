import { roleCounts, type Role } from './roles';
export type { Role } from './roles';
export type Phase = 'night' | 'dawn' | 'day' | 'vote' | 'end';

export type VerdictKind =
  | 'dawn_kill'
  | 'dawn_safe'
  | 'vote_exile'
  | 'vote_runoff'
  | 'vote_none';

export type Verdict = {
  seq: number;
  kind: VerdictKind;
  round: number;
  targetId?: string;
  tiedIds?: string[];
  tally?: { id: string; votes: number }[];
  abstainCount?: number;
  winner?: string;
};

const ABSTAIN = 'abstain';

/** Server-authoritative rules for the fixed eight-player prototype. */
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

  private readonly playerIds: string[];
  private readonly seerInfo: Record<string, string> = {};
  private verdictSeq = 0;
  private doctorLastTarget = '';
  private runoffCandidates: string[] | null = null;
  private hasRunoff = false;

  constructor(ids: string[]) {
    if (ids.length !== 8) {
      throw new Error('เกมนี้ต้องมีผู้เล่น 8 คนพอดี');
    }
    if (ids.some((id) => typeof id !== 'string' || id.trim() === '') || new Set(ids).size !== ids.length) {
      throw new Error('รหัสผู้เล่นต้องไม่ว่างและห้ามซ้ำกัน');
    }

    this.playerIds = [...ids];
    const rolePool = (Object.keys(roleCounts) as Role[]).flatMap(role =>
      Array<Role>(roleCounts[role]).fill(role),
    );
    this.shuffle(rolePool);
    this.roles = Object.fromEntries(ids.map((id, index) => [id, rolePool[index]])) as Record<string, Role>;
  }

  /** Valid targets for this player's current action. */
  targets(id: string): string[] {
    if (!this.roles[id] || this.dead.includes(id) || this.phase === 'end') return [];
    const alive = this.alivePlayers();

    if (this.phase === 'night') {
      switch (this.roles[id]) {
        case 'wolf':
          return alive.filter((target) => this.roles[target] !== 'wolf');
        case 'seer':
          return alive.filter((target) => target !== id);
        case 'doctor':
          return alive.filter((target) => target !== this.doctorLastTarget);
        default:
          return [];
      }
    }

    if (this.phase === 'vote') {
      const candidates = alive.filter((target) =>
        target !== id && (!this.runoffCandidates || this.runoffCandidates.includes(target)),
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
        this.runoffCandidates = null;
        this.hasRunoff = false;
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
    this.news = `${id} ออกจากเกม`;
    this.checkWinner();
    return true;
  }

  /** The latest private result for the seer; all other roles receive no result. */
  info(id: string): string {
    if (this.roles[id] !== 'seer') return '';
    return this.seerInfo[id] ?? '';
  }

  private resolveNight(): void {
    const alive = this.alivePlayers();
    const wolfVotes = alive
      .filter((id) => this.roles[id] === 'wolf')
      .map((id) => this.choices[id])
      .filter((target): target is string => Boolean(target) && alive.includes(target) && this.roles[target] !== 'wolf');
    const killTarget = this.uniqueTopTarget(wolfVotes);

    const doctorId = alive.find((id) => this.roles[id] === 'doctor');
    const protectedTarget = doctorId ? this.choices[doctorId] ?? '' : '';
    this.doctorLastTarget = protectedTarget;

    const seerId = alive.find((id) => this.roles[id] === 'seer');
    const inspectedTarget = seerId ? this.choices[seerId] : undefined;
    if (seerId && inspectedTarget && alive.includes(inspectedTarget)) {
      this.seerInfo[seerId] = `${inspectedTarget}: ${this.roles[inspectedTarget] === 'wolf' ? 'เป็นหมาป่า' : 'ไม่ใช่หมาป่า'}`;
    }

    const killed = Boolean(killTarget && killTarget !== protectedTarget);
    if (killed && killTarget) {
      this.dead.push(killTarget);
      this.fate[killTarget] = 'wolf';
      this.news = `รุ่งเช้า ${killTarget} ถูกพบว่าเสียชีวิต`;
    } else {
      this.news = 'รุ่งเช้ามาถึงโดยไม่มีผู้เสียชีวิต';
    }
    this.lastVerdict = {
      seq: ++this.verdictSeq,
      kind: killed ? 'dawn_kill' : 'dawn_safe',
      round: this.round,
      targetId: killed ? killTarget : undefined,
    };
    this.choices = {};
  }

  private resolveVote(): void {
    const alive = this.alivePlayers();
    const abstainCount = alive.filter((id) => this.choices[id] === ABSTAIN).length;
    const votes = Object.entries(this.choices)
      .filter(([voter, target]) => alive.includes(voter) && target !== ABSTAIN && alive.includes(target));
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
    if (leaders.length > 1 && !this.hasRunoff) {
      this.hasRunoff = true;
      this.runoffCandidates = leaders;
      this.news = `คะแนนเสมอกัน (${leaders.join(', ')}) ให้ลงคะแนนซ้ำเฉพาะผู้ที่เสมอ`;
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_runoff',
        round: voteRound,
        tiedIds: [...leaders],
        tally,
        abstainCount,
      };
      this.choices = {};
      return;
    }

    this.runoffCandidates = null;
    if (leaders.length === 1) {
      const expelled = leaders[0];
      this.dead.push(expelled);
      this.fate[expelled] = 'vote';
      this.news = `ที่ประชุมลงคะแนนคัด ${expelled} ออกจากเกม`;
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_exile',
        round: voteRound,
        targetId: expelled,
        tally,
        abstainCount,
      };
    } else {
      this.news = 'ไม่มีผู้ถูกคัดออกจากการลงคะแนน';
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_none',
        round: voteRound,
        tally,
        abstainCount,
      };
    }
    this.choices = {};

    if (this.checkWinner()) {
      if (this.lastVerdict) this.lastVerdict.winner = this.winner;
      return;
    }
    this.round += 1;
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
    return this.playerIds.filter((id) => !this.dead.includes(id));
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
