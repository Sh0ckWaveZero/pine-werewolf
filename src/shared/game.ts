import { deckError, extraRoles, teamOf, type Counts, isWolf, roleLabels, MAX_PLAYERS, MIN_PLAYERS, ROLES, roleCountsFor, type Role, type Rules } from './roles';
export type { Role } from './roles';
export type Phase = 'night' | 'dawn' | 'day' | 'vote' | 'hunt' | 'end';

export type VerdictKind =
  | 'dawn_kill'
  | 'dawn_safe'
  | 'vote_exile'
  | 'vote_none'
  | 'hunt_shot'
  | 'hunt_none';

export type Verdict = {
  seq: number;
  kind: VerdictKind;
  round: number;
  targetId?: string;
  specialNews?: string;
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
  fallen?: string[];
  actions?: { id: string; target: string; role?: Role; seen?: Role }[];
  /** The doctor protected the wolves' target. */
  saved?: boolean;
  /** The wolves split their votes, so nobody was bitten. */
  tie?: string[];
};
export type VoteRecord = {
  votes: { id: string; target: string }[];
  abstained: string[];
  /** Alive players who cast nothing before the deadline. */
  skipped: string[];
  exiled?: string;
  spared?: string;
  shot?: string;
  tied?: string[];
  /** The top choice got half the ballots or fewer, so nobody was exiled. */
  noMajority?: boolean;
};
export type RoundRecord = {
  round: number;
  /** The vote played on day one, before night 1. */
  opening?: boolean;
  night?: NightRecord;
  /** The tied ballot that led to a second one; `vote` then holds the second. */
  firstVote?: VoteRecord;
  vote?: VoteRecord;
  /** Players who quit during this round. */
  events?: string[];
  left?: string[];
};

type Powers = {
  reserve?: Role;
  turn?: string;
  lovers?: string[];
  cupidFirst?: string;
  copies?: Record<string,string>;
  exiled?: string;
  recalled?: boolean;
  bitten?: string[];
  cult?: string[];
  accuse?: {id:string; night:number};
  jury?: Record<string, boolean>;
  lost?: string[];
  notices?: Record<string,string[]>;
  signal?: string;
  signals?: number;
  signalDay?: number;
  /** Original rules: the witch is awake, after everyone else has finished the night. */
  brew?: boolean;
  /** The witch is called every night: she was dealt, or she may be the Drunk's face-down card. */
  callWitch?: boolean;
  /** Tonight's victims, fixed when the witch wakes so a player who quits cannot change them. */
  prey?: string[];
  /** The victim the witch saves tonight. */
  heal?: string;
  /** Players the spellcaster has already silenced. */
  muted?: string[];
  /** Dead hunters who still owe a shot, in the order they fell. */
  shooters?: string[];
  /** What follows the shot. */
  after?: 'day' | 'night';
  /** Seers who already have tonight's answer. */
  looked?: string[];
  poisoned?: boolean;
  healed?: boolean;
  marked?: string;
  delayed?: string;
  silenced?: string;
  immuneUsed?: boolean;
  hungry?: boolean;
  revenge?: boolean;
  secondPrey?: string;
};
export type GameSnapshot = {
  powers?: Powers;
  /** Absent in games saved before the original rules existed; those keep the classic rules. */
  rules?: Rules;
  version: 1;
  playerIds: string[];
  roles: Record<string, Role>;
  phase: Phase;
  round: number;
  dead: string[];
  fate: Record<string, 'wolf' | 'vote' | 'power' | 'left'>;
  choices: Record<string, string>;
  news: string;
  winner: string;
  lastVerdict?: Verdict;
  history: RoundRecord[];
  seerInfo: Record<string, string>;
  verdictSeq: number;
  openingDay: boolean;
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
    fallen?: { name: string; role: string }[];
    actions?: string[];
    killed?: { name: string; role: string };
    saved?: boolean;
    tie?: string[];
  };
  firstVote?: GmVote;
  vote?: GmVote;
  events?: string[];
  left?: string[];
};
export type GmVote = {
  votes: { name: string; target: string }[];
  abstained: string[];
  skipped: string[];
  spared?: string;
  shot?: string;
  exiled?: { name: string; role: string };
  tied?: string[];
  noMajority?: boolean;
};

const ABSTAIN = 'abstain';

/** Server-authoritative rules for a table of four to twelve players. */
export class Game {
  readonly roles: Record<string, Role>;
  readonly rules: Rules;
  phase: Phase = 'night';
  round = 1;
  dead: string[] = [];
  /** How each dead player left the game: night attack or village vote. */
  fate: Record<string, 'wolf' | 'vote' | 'power' | 'left'> = {};
  choices: Record<string, string> = {};
  news = 'เกมเริ่มแล้ว กลางคืนมาเยือน';
  winner = '';
  lastVerdict?: Verdict;
  history: RoundRecord[] = [];

  private readonly playerIds: string[];
  private readonly seerInfo: Record<string, string> = {};
  powers: Powers = {};
  private verdictSeq = 0;

  /** True until the first vote ends: the game opens with a day, then night 1 follows. */
  private openingDay = false;
  /** The doctor may not protect the same player on two nights in a row. */
  private lastProtected: string | undefined;

  constructor(ids: string[], options: { counts?: Counts; deck?: number; openingDay?: boolean; rules?: Rules } = {}) {
    if (ids.length < MIN_PLAYERS || ids.length > MAX_PLAYERS) {
      throw new Error(`เกมนี้เล่นได้ ${MIN_PLAYERS}–${MAX_PLAYERS} คน`);
    }
    if (ids.some((id) => typeof id !== 'string' || id.trim() === '') || new Set(ids).size !== ids.length) {
      throw new Error('รหัสผู้เล่นต้องไม่ว่างและห้ามซ้ำกัน');
    }

    this.playerIds = [...ids];
    this.rules = options.rules ?? 'classic';
    const counts = options.counts ?? roleCountsFor(ids.length, options.deck);
    const error = deckError(counts, ids.length);
    if (error) throw Error(error);
    const rolePool = ROLES.flatMap(role => Array<Role>(counts[role]).fill(role));
    if (counts.drunk) {
      // Build n+1 cards, then shuffle only eligible cards into the face-down slot.
      const pool = extraRoles(counts);
      rolePool.push(pool[Math.floor(Math.random() * pool.length)]);
      this.shuffle(rolePool);
      const wolves = rolePool.filter(isWolf).length;
      const index = rolePool.findIndex(r => !['drunk','cupid','doppel','ghost','mason'].includes(r) && (!isWolf(r) || wolves > 1));
      this.powers.reserve = rolePool.splice(index, 1)[0];
    }
    if (counts.witch || counts.drunk) this.powers.callWitch = true;
    this.shuffle(rolePool);
    this.roles = Object.fromEntries(ids.map((id, index) => [id, rolePool[index]])) as Record<string, Role>;
    this.openingDay = options.openingDay ?? false;
    if (this.openingDay) {
      this.phase = 'day';
      this.news = 'เกมเริ่มแล้ว ช่วงกลางวันแรกเริ่มขึ้น';
    }
    this.history = this.openingDay ? [{ round: 1, opening: true }] : [{ round: 1 }];
    for (const id of ids) {
      if (this.roles[id] === 'ghost') {
        this.dead.push(id);
        this.fate[id] = 'power';
        this.event(id + ' เป็นผีตั้งแต่เริ่มเกม');
      }
      if (this.roles[id] === 'cult') this.powers.cult = [id];
    }
  }

  snapshot(): GameSnapshot {
    return structuredClone({
      powers: this.powers,
      rules: this.rules,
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
      !['night', 'dawn', 'day', 'vote', 'hunt', 'end'].includes(snapshot.phase) ||
      !Number.isInteger(snapshot.round) ||
      snapshot.round < 1
    ) {
      throw new Error('Invalid saved game');
    }
    const game = new Game(snapshot.playerIds, {
      openingDay: snapshot.openingDay,
      rules: snapshot.rules,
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
    game.powers = { ...snapshot.powers };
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

  /** The players a second ballot is between, while one is open. */
  get runoff(): string[] | undefined {
    const record = this.history[this.history.length - 1];
    return this.phase === 'vote' && !record.vote ? record.firstVote?.tied : undefined;
  }

  get original() { return this.rules === 'original'; }

  /** The dead hunter whose shot the table is waiting for. */
  get shooter() { return this.phase === 'hunt' ? this.powers.shooters?.[0] : undefined; }

  /** Valid targets for this player's current action. */
  targets(id: string): string[] {
    if (this.phase === 'hunt') {
      return id === this.shooter
        ? [...this.alivePlayers().filter(a => a !== this.powers.exiled), ABSTAIN]
        : [];
    }
    if (!this.roles[id] || this.dead.includes(id) || this.phase === 'end') return [];
    const alive = this.alivePlayers();

    if (this.phase === 'night') {
      if (this.powers.looked?.includes(id)) return [];
      if (this.powers.brew) {
        return this.roles[id] === 'witch' && !this.powers.poisoned ? [...alive.filter(a => a !== id), ABSTAIN] : [];
      }
      if (this.original && ['witch', 'hunter'].includes(this.roles[id])) return [];
      switch (this.roles[id]) {
        case 'cupid': return this.round === 1 ? alive : [];
        case 'doppel': return this.round === 1 ? alive.filter(a => a !== id) : [];
        case 'vampire': return alive.filter(a => this.roles[a] !== 'vampire');
        case 'cult': {
          const cult = new Set(this.powers.cult);
          return alive.filter(a => !cult.has(a));
        }
        case 'hag': return alive.filter(a => a !== id);
        case 'wolf':
        case 'cub':
        case 'wolfman':
          return this.powers.hungry && !this.original ? [] : alive.filter(target => !isWolf(this.roles[target]));
        case 'apprentice':
          return alive.some(a => this.roles[a] === 'seer') ? [] : alive.filter(a => a !== id);
        case 'witch':
          return this.powers.poisoned ? [] : alive.filter(a => a !== id);
        case 'spellcaster': {
          if (!this.original) return alive.filter(a => a !== id);
          const muted = new Set(this.powers.muted);
          return alive.filter(a => !muted.has(a));
        }
        case 'hunter':
        case 'mystic':
        case 'seer':
          return alive.filter((target) => target !== id);
        case 'doctor':
          return alive.filter((target) => target !== id && target !== this.lastProtected);
        default:
          return [];
      }
    }

    if (this.phase === 'vote') {
      if (id === this.powers.exiled) return [];
      const runoff = this.runoff && new Set(this.runoff);
      const candidates = alive.filter((target) =>
        target !== id && target !== this.powers.exiled && (!runoff || runoff.has(target)),
      );
      return this.roles[id] === 'idiot' ? candidates : [...candidates, ABSTAIN];
    }

    return [];
  }

  /** Record or replace a player's current action. */
  choose(id: string, target: string): void {
    if (!this.roles[id]) throw new Error('ไม่พบผู้เล่นนี้');
    if (!this.targets(id).includes(target)) {
      throw new Error('ผู้เล่นนี้เลือกเป้าหมายดังกล่าวไม่ได้ในช่วงนี้');
    }
    if (this.phase === 'night' && this.roles[id] === 'cupid' && this.choices[id] !== target) {
      this.powers.cupidFirst = this.choices[id];
    }
    if (this.doubleHunt(id) && this.choices[id] !== target) {
      this.powers.secondPrey = this.choices[id];
    }
    this.choices[id] = target;
  }

  /** A seer confirms: the answer comes at once, so tonight's choice is final. Returns false for every other role. */
  look(id: string): boolean {
    const target = this.choices[id];
    if (this.phase !== 'night' || !['seer', 'apprentice', 'mystic'].includes(this.roles[id]) || !this.targets(id).includes(target)) return false;
    this.see(id, target);
    (this.powers.looked ??= []).push(id);
    return true;
  }

  private see(id: string, target: string) {
    this.seerInfo[id] = target + ': ' + (this.roles[id] === 'mystic'
      ? roleLabels[this.roles[target]]
      : (this.appearsWolf(target) ? 'เป็น' : 'ไม่ใช่') + (this.original ? 'หมาป่าหรือแวมไพร์' : 'หมาป่า'));
  }

  /** What the seer sees. The original seer spots vampires too, without telling the two apart. */
  private appearsWolf(id: string) {
    const role = this.roles[id];
    return role === 'lycan' || (isWolf(role) && role !== 'wolfman') || (this.original && role === 'vampire');
  }

  /** The victims the living witch may still save tonight. */
  healable(id: string): string[] {
    const p = this.powers;
    if (this.phase !== 'night' || !p.brew || this.roles[id] !== 'witch' || p.healed) return [];
    const dead = new Set(this.dead);
    return dead.has(id) ? [] : (p.prey ?? []).filter(a => !dead.has(a));
  }

  /** Save one victim; an empty target takes the potion back. */
  heal(id: string, target: string) {
    const options = this.healable(id);
    if (options.includes(target)) this.powers.heal = target;
    else if (options.length && !target) this.powers.heal = undefined;
  }

  doubleHunt(id: string) {
    return this.phase === 'night' && this.powers.revenge && isWolf(this.roles[id])
      && !this.dead.includes(id) && this.alivePlayers().filter(a => isWolf(this.roles[a])).length === 1;
  }

  /** Advance the game one public stage, resolving actions at the server. */
  next(): void {
    if (this.phase === 'end') return;

    switch (this.phase) {
      case 'night':
        // The witch is called even if she is dead or only a possible face-down card, so the wait gives nothing away.
        if (this.original && !this.powers.brew && (this.powers.callWitch || Object.values(this.roles).includes('witch'))) {
          this.powers.prey = this.attacks();
          this.powers.brew = true;
          break;
        }
        this.powers.brew = undefined;
        this.resolveNight();
        this.phase = 'dawn';
        if (this.checkWinner() && this.lastVerdict) {
          this.lastVerdict.winner = this.winner;
        }
        break;
      case 'dawn':
        this.choices = {};
        if (this.powers.shooters?.length) this.beginHunt('day');
        else this.phase = 'day';
        break;
      case 'day':
        this.phase = 'vote';
        this.choices = {};
        break;
      case 'vote':
        this.resolveVote();
        break;
      case 'hunt':
        this.resolveShot();
        break;
    }
  }

  /** A player who quits mid-game is out for good; returns false if there was nothing to do. */
  forfeit(id: string): boolean {
    if (!this.roles[id] || this.dead.includes(id) || this.phase === 'end') return false;
    this.eliminate(id, 'left');
    delete this.choices[id];
    const record = this.currentRound();
    if (!record.left) record.left = [];
    record.left.push(id);
    this.news = `${id} ออกจากเกม`;
    this.checkWinner();
    return true;
  }

  info(id: string): string {
    const role = this.roles[id];
    if (role === 'cupid' && this.phase === 'night' && this.round === 1)
      return this.powers.cupidFirst ? 'คู่รัก ' + this.powers.cupidFirst + ' กับ ' + this.choices[id] : 'เลือกสองคนต่อกันเพื่อจับคู่';
    if (this.powers.silenced === id) return 'คุณถูกปิดเสียงจนถึงกลางคืน';
    if (role === 'vampire') return 'แวมไพร์ ' + this.playerIds.filter(a => this.roles[a] === 'vampire').join(', ');
    if (this.doubleHunt(id)) return this.powers.secondPrey
      ? 'ล่าสองคน · เป้าแรก ' + this.powers.secondPrey + ' และเป้าล่าสุด'
      : 'ล่าสองคน · เลือกสองที่นั่งต่อกัน ระบบใช้สองเป้าล่าสุด';
    if (isWolf(role) && this.phase === 'night' && this.powers.hungry && !this.original) return 'ฝูงติดเชื้อ คืนนี้ล่าไม่ได้';
    if (isWolf(role) && this.phase === 'night' && this.powers.revenge) return 'คืนล้างแค้น · เลือกเหยื่อต่างกันเพื่อล่าสองคน';
    if (role === 'mason' || role === 'minion') {
      const peers = this.playerIds.filter(a => a !== id && (role === 'mason' ? this.roles[a] === 'mason' : isWolf(this.roles[a])));
      return (role === 'mason' ? 'สมาชิกสมาคม ' : 'ฝูงหมาป่า ') + peers.join(', ');
    }
    if (this.powers.delayed === id) return 'คุณถูกกัด จะตายในรุ่งเช้าถัดไป';
    return this.seerInfo[id] ?? '';
  }

  private event(message: string) {
    (this.currentRound().events ??= []).push(message);
  }

  private notify(id: string, message: string) {
    ((this.powers.notices ??= {})[id] ??= []).push(message);
  }

  private changeRole(id: string, next: Role) {
    this.roles[id] = next;
    delete this.seerInfo[id];
    if (next === 'cult') (this.powers.cult ??= []).push(id);
    if (isWolf(next) || next === 'vampire') this.powers.cult = this.powers.cult?.filter(a => a !== id);
    this.notify(id, 'บทใหม่ของคุณคือ ' + roleLabels[next]);
    this.event(id + ' เปลี่ยนเป็น ' + roleLabels[next]);
  }

  // Share a live index across a batch of attacks, including chained lover and hunter deaths.
  private eliminate(id: string, cause: 'wolf' | 'vote' | 'power' | 'left', dead = new Set(this.dead)) {
    if (dead.has(id)) return;
    dead.add(id);
    this.dead.push(id);
    this.fate[id] = cause;
    const role = this.roles[id];
    if (cause === 'power') this.event(id + ' เสียชีวิต · ' + roleLabels[role]);
    for (const [copy, target] of Object.entries(this.powers.copies ?? {})) {
      if (target === id && !dead.has(copy) && this.roles[copy] === 'doppel') this.changeRole(copy, role);
    }
    const lovers = this.powers.lovers;
    if (lovers?.includes(id)) {
      const partner = lovers.find(a => a !== id);
      if (partner && !dead.has(partner)) {
        this.event(partner + ' ตายตามคู่รัก');
        this.eliminate(partner, 'power', dead);
      }
    }
    if (cause === 'left') return;
    if (role === 'cub') this.powers.revenge = true;
    if (role === 'diseased' && cause === 'wolf') this.powers.hungry = true;
    if (this.original) {
      if (role === 'tanner' && !this.powers.lost?.includes(id)) this.winner = 'tanner';
      if (role === 'hunter') this.hunterFell(id, dead);
      return;
    }
    const mark = this.powers.marked;
    if (role === 'hunter' && mark && !dead.has(mark)) {
      this.eliminate(mark, 'power', dead);
      this.news += ' · นายพรานยิง ' + mark;
    }
  }

  /** A dead hunter takes the nearest vampire along; with no vampire left the hunter chooses. */
  private hunterFell(id: string, dead: Set<string>) {
    const seat = this.playerIds.indexOf(id), seats = this.playerIds.length;
    const distance = (a: string) => {
      const d = Math.abs(this.playerIds.indexOf(a) - seat);
      return Math.min(d, seats - d);
    };
    const vampire = this.alivePlayers()
      .filter(a => this.roles[a] === 'vampire')
      .sort((a, b) => distance(a) - distance(b))[0];
    if (!vampire) (this.powers.shooters ??= []).push(id);
    else {
      this.event('นายพราน ' + id + ' ล้มแวมไพร์ ' + vampire);
      this.eliminate(vampire, 'power', dead);
    }
  }

  private beginHunt(after: 'day' | 'night') {
    this.phase = 'hunt';
    this.powers.after = after;
    this.news = this.shooter + ' เป็นนายพราน กำลังเลือกว่าจะยิงใคร';
  }

  private resolveShot() {
    const p = this.powers;
    const hunter = this.shooter!;
    const target = this.choices[hunter];
    p.shooters = p.shooters!.slice(1);
    this.choices = {};
    const before = this.dead.length;
    if (target && target !== ABSTAIN && !this.dead.includes(target)) {
      this.event('นายพราน ' + hunter + ' ยิง ' + target);
      this.eliminate(target, 'power');
      const extra = this.dead.slice(before + 1);
      this.news = 'นายพราน ' + hunter + ' ยิง ' + target + (extra.length ? ' · เสียชีวิต ' + extra.join(', ') : '');
      this.lastVerdict = {
        seq: ++this.verdictSeq, kind: 'hunt_shot', round: this.round, targetId: target, specialNews: this.news,
      };
    } else {
      this.news = 'นายพราน ' + hunter + ' ไม่ยิงใคร';
      this.event(this.news);
      // A new card even without a shot: this may be the moment the game ends.
      this.lastVerdict = { seq: ++this.verdictSeq, kind: 'hunt_none', round: this.round, specialNews: this.news };
    }
    if (this.checkWinner()) {
      if (this.lastVerdict) this.lastVerdict.winner = this.winner;
    } else if (p.shooters.length) this.beginHunt(p.after!);
    else if (p.after === 'day') this.phase = 'day';
    else this.endDay();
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

  get dayNumber() { return this.openingDay ? 0 : this.round; }

  signal(id: string, value: string) {
    const p = this.powers;
    if (this.phase !== 'day' || this.roles[id] !== 'ghost' || p.signalDay === this.dayNumber || (p.signals ?? 0) >= 4) return;
    if (!this.playerIds.includes(value) && !['ใช่','ไม่ใช่','ไม่แน่ใจ','🏠','🐺','🦇','☀️','⚖️'].includes(value)) return;
    p.signalDay = this.dayNumber;
    p.signals = (p.signals ?? 0) + 1;
    p.signal = this.playerIds.includes(value) ? 'ชี้ไปที่ ' + value : value;
    this.event('ผีส่งสัญญาณ ' + p.signal);
  }

  accuse(id: string) {
    if ((!this.original && this.roles[id] !== 'mason') || !this.roles[id] || this.dead.includes(id) || this.phase === 'end' || this.powers.accuse) return;
    this.powers.accuse = { id, night: this.openingDay ? 1 : this.round + 1 };
    this.powers.jury = {};
  }

  juror(id: string) {
    const trial = this.powers.accuse;
    return this.phase === 'night' && !this.powers.brew && trial?.night === this.round && id !== trial.id &&
      !this.dead.includes(id) && this.roles[id] === 'mason' && !this.dead.includes(trial.id);
  }

  private beginNight() {
    const p = this.powers;
    p.signal = p.exiled = undefined;
    p.recalled = false;
    const turn = p.turn;
    p.turn = undefined;
    if (turn && !this.dead.includes(turn)) this.changeRole(turn, 'wolf');
    if (this.round === 3 && p.reserve) {
      const drunk = this.alivePlayers().find(a => this.roles[a] === 'drunk');
      if (drunk) this.changeRole(drunk, p.reserve);
      p.reserve = undefined;
    }
  }

  private wolfVotes(): string[] {
    const alive = this.alivePlayers();
    const living = new Set(alive);
    const votes = alive
      .filter((id) => isWolf(this.roles[id]))
      .map((id) => this.choices[id])
      .filter((target): target is string => Boolean(target) && living.has(target) && !isWolf(this.roles[target]));
    const second = this.powers.secondPrey;
    if (this.powers.revenge && second && living.has(second)) votes.push(second);
    return votes;
  }

  /** Who the pack brings down tonight, before anyone is protected or healed. */
  private attacks(): string[] {
    const { hungry, revenge } = this.powers;
    if (hungry) return [];
    const votes = this.wolfVotes();
    const targets = [...new Set(votes)];
    if (this.original) {
      // The rulebook wants one agreed target (two after a cub dies); a split or silent wolf means no kill.
      const pack = this.alivePlayers().filter(a => isWolf(this.roles[a])).length;
      return votes.length >= pack && targets.length <= (revenge ? 2 : 1) ? targets : [];
    }
    return revenge
      ? targets.slice(0, 2)
      : [this.uniqueTopTarget(votes)].filter((a): a is string => !!a);
  }

  private resolveNight(): void {
    const alive = this.alivePlayers();
    const nightRoles = { ...this.roles };
    const living = new Set(alive);
    const powers = this.powers;
    const wolfVotes = this.wolfVotes();
    const attacks = powers.prey ?? this.attacks();
    powers.prey = powers.secondPrey = undefined;
    powers.hungry = powers.revenge = false;
    const actor = (role: Role) => alive.find(a => this.roles[a] === role);
    const pick = (role: Role) => {
      const id = actor(role);
      return id && living.has(this.choices[id]) ? this.choices[id] : undefined;
    };
    const first = powers.cupidFirst, second = pick('cupid');
    if (this.round === 1 && first && second && first !== second && living.has(first)) {
      powers.lovers = [first,second];
      this.notify(first, 'คู่รักของคุณคือ ' + second);
      this.notify(second, 'คู่รักของคุณคือ ' + first);
      this.event('กามเทพจับคู่ ' + first + ' กับ ' + second);
    }
    powers.cupidFirst = undefined;
    const copy = actor('doppel'), model = pick('doppel');
    if (copy && model && this.round === 1) powers.copies = { [copy]: model };
    powers.exiled = pick('hag');
    const victims = alive.filter(a => this.roles[a] === 'vampire').map(a => this.choices[a]).filter(a => living.has(a));
    const bite = this.uniqueTopTarget(victims) ?? victims[0];
    powers.bitten = bite ? [bite] : [];
    if (bite) this.event('แวมไพร์กัด ' + bite);
    const recruit = pick('cult');
    if (recruit) {
      if (isWolf(this.roles[recruit]) || this.roles[recruit] === 'vampire') this.event(recruit + ' ปฏิเสธลัทธิ');
      else {
        (powers.cult ??= []).push(recruit);
        this.notify(recruit, 'คุณเข้าร่วมลัทธิแล้ว');
        this.event(recruit + ' เข้าร่วมลัทธิ');
      }
    }
    const doctorId = actor('doctor');
    const protectedTarget = pick('doctor');
    this.lastProtected = protectedTarget;
    const seerId = actor('seer') ?? actor('apprentice');
    const inspectedTarget = seerId ? this.choices[seerId] : undefined;
    const appearsWolf = !!inspectedTarget && this.appearsWolf(inspectedTarget);
    if (seerId && inspectedTarget && living.has(inspectedTarget)) this.see(seerId, inspectedTarget);
    const mystic = actor('mystic'), actual = pick('mystic');
    if (mystic && actual) this.see(mystic, actual);
    powers.looked = undefined;
    powers.marked = pick('hunter') ?? powers.marked;
    powers.silenced = pick('spellcaster');
    if (powers.silenced) (powers.muted ??= []).push(powers.silenced);
    const delayed = powers.delayed;
    powers.delayed = undefined;
    const before = this.dead.length;
    this.news = '';
    if (powers.accuse?.night === this.round) {
      const accused = powers.accuse.id;
      const jury = alive.filter(a => this.juror(a));
      const yes = jury.filter(a => powers.jury?.[a]).length;
      for (const a of jury) this.event(a + ' ลงมติ Mason · ' + (powers.jury?.[a] === undefined ? 'ไม่ลงคะแนน' : powers.jury[a] ? 'ลงโทษ' : 'ยกโทษ'));
      if (yes * 2 > jury.length) {
        (powers.lost ??= []).push(accused);
        this.notify(accused, 'สมาคมตัดสินลงโทษ คุณเสียชีวิตและแพ้เกมทันที');
        this.event(accused + ' ถูกสมาคมลงโทษและแพ้ทันที');
        this.eliminate(accused, 'power');
      }
      powers.accuse = powers.jury = undefined;
    }
    if (delayed && living.has(delayed)) this.eliminate(delayed, 'wolf');
    const witch = actor('witch');
    const healed = witch && powers.heal;
    powers.heal = undefined;
    if (healed) {
      powers.healed = true;
      this.event('แม่มด ' + witch + ' ใช้ยาช่วย ' + healed);
    }
    const dead = new Set(this.dead);
    for (const target of attacks) {
      if (target === protectedTarget || target === healed || dead.has(target)) continue;
      if (this.roles[target] === 'vampire') continue;
      if (this.roles[target] === 'cursed') {
        powers.turn = target;
        this.notify(target, 'คุณถูกสาป จะกลายเป็นหมาป่าในคืนถัดไป');
        this.event(target + ' ถูกสาป');
        continue;
      }
      if (!this.original && witch && !powers.healed) powers.healed = true;
      else if (this.roles[target] === 'tough') powers.delayed = target;
      else this.eliminate(target, 'wolf', dead);
    }
    const poison = pick('witch');
    if (poison && !powers.poisoned) {
      powers.poisoned = true;
      // The original bodyguard stops any night attack from another player, except a vampire's bite.
      if (!this.original || poison !== protectedTarget) this.eliminate(poison, 'power');
    }
    const fallen = this.dead.slice(before);
    const killTarget = fallen[0];
    const killed = !!killTarget;
    this.news = !killed ? 'คืนที่ผ่านมาสงบสุข · ไม่มีใครตาย'
      : fallen.length === 1 && this.fate[killTarget] === 'wolf'
        ? `เมื่อคืน ${killTarget} ถูกหมาป่าล่า` : 'เมื่อคืนเสียชีวิต ' + fallen.join(', ');
    this.lastVerdict = {
      seq: ++this.verdictSeq,
      kind: killed ? 'dawn_kill' : 'dawn_safe',
      round: this.round,
      targetId: killed ? killTarget : undefined,
    };

    if (fallen.length > 1 || (killTarget && this.fate[killTarget] === 'power')) this.lastVerdict.specialNews = this.news;
    const nightRecord: NightRecord = {
      wolves: alive
        .filter((id) => isWolf(nightRoles[id]))
        .map((id) => {
          const target = this.choices[id];
          return target === undefined ? { id } : { id, target };
        }),
    };
    if (fallen.length > 1) nightRecord.fallen = fallen;
    const actions = alive.filter(id => ['witch','hunter','spellcaster','mystic','doppel','hag','vampire','cult'].includes(nightRoles[id]) && this.choices[id] && this.choices[id] !== ABSTAIN)
      .map(id => ({ id, target: this.choices[id], role: nightRoles[id], seen: nightRoles[this.choices[id]] }));
    if (actions.length) nightRecord.actions = actions;
    if (doctorId) {
      const target = this.choices[doctorId];
      nightRecord.doctor = target === undefined ? { id: doctorId } : { id: doctorId, target };
    }
    if (seerId) {
      // A target who left mid-night gives the seer no answer, so none is recorded.
      nightRecord.seer = inspectedTarget === undefined
        ? { id: seerId }
        : alive.includes(inspectedTarget)
          ? { id: seerId, target: inspectedTarget, wolf: appearsWolf }
          : { id: seerId, target: inspectedTarget };
    }
    if (killed && killTarget) nightRecord.killed = killTarget;
    if (protectedTarget && attacks.includes(protectedTarget)) nightRecord.saved = true;
    const tieTargets: string[] = [];
    if (!attacks.length && wolfVotes.length > 0) {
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
    this.currentRound().night = nightRecord;
    this.choices = {};
  }

  private resolveVote(): void {
    const alive = this.alivePlayers().filter(a => a !== this.powers.exiled);
    const deathsBefore = this.dead.length;
    const idiot = alive.find(a => this.roles[a] === 'idiot');
    if (idiot && !this.choices[idiot]) {
      const options = this.targets(idiot);
      if (options.length) this.choices[idiot] = options[Math.floor(Math.random() * options.length)];
    }
    const abstainCount = alive.filter((id) => this.choices[id] === ABSTAIN).length;
    const living = new Set(alive);
    const votes = Object.entries(this.choices)
      .filter(([voter, target]) => living.has(voter) && target !== ABSTAIN && living.has(target));
    const tallyMap = new Map<string, number>();
    let total = 0;
    for (const [voter, target] of votes) {
      const weight = this.roles[voter] === 'mayor' ? 2 : 1;
      total += weight;
      tallyMap.set(target, (tallyMap.get(target) ?? 0) + weight);
    }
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

    const voteRecord: VoteRecord = {
      // Keep a ballot even when its target left mid-vote; the tally above ignores it.
      votes: alive.flatMap((id) => {
        const target = this.choices[id];
        return target !== undefined && target !== ABSTAIN ? [{ id, target }] : [];
      }),
      abstained: alive.filter((id) => this.choices[id] === ABSTAIN),
      skipped: alive.filter((id) => this.choices[id] === undefined),
    };

    const voteRound = this.round;
    // A player is exiled only with more than half of the ballots cast (abstentions do not count).
    // The rulebook counts every player who may vote, so an abstention is a vote to spare.
    const quorum = this.original
      ? alive.reduce((n, id) => n + (this.roles[id] === 'mayor' ? 2 : 1), 0)
      : total;
    const majority = leaders.length === 1 && highScore * 2 > quorum;
    // The first tie of the day goes back to the voters once, between the tied players only.
    if (leaders.length > 1 && !this.runoff) {
      this.currentRound().firstVote = { ...voteRecord, tied: [...leaders] };
      this.news = `คะแนนเสมอกัน (${leaders.join(', ')}) คนละ ${highScore} เสียง โหวตใหม่อีก 1 รอบ`;
      this.choices = {};
      return;
    }
    const spared = majority && this.roles[leaders[0]] === 'prince' && !this.powers.immuneUsed;
    if (spared) {
      voteRecord.spared = leaders[0];
      this.powers.immuneUsed = true;
      this.news = leaders[0] + ' เป็นเจ้าชาย จึงรอดจากการถูกขับครั้งแรก';
      this.lastVerdict = { specialNews: this.news, seq: ++this.verdictSeq, kind: 'vote_none', round: voteRound, tally, abstainCount };
    } else if (majority) {
      const expelled = leaders[0];
      this.news = `หมู่บ้านลงมติขับ ${expelled} ออกจากเกม`;
      if (!this.original && this.roles[expelled] === 'hunter' && !this.powers.marked) {
        this.powers.marked = votes.find(([voter]) => voter === expelled)?.[1];
      }
      const before = this.dead.length;
      this.eliminate(expelled, 'vote');
      if (!this.original && this.roles[expelled] === 'hunter' && this.dead.length > before + 1) voteRecord.shot = this.powers.marked;
      if (!this.original && this.roles[expelled] === 'tanner') this.winner = 'tanner';
      this.lastVerdict = {
        seq: ++this.verdictSeq,
        kind: 'vote_exile',
        round: voteRound,
        targetId: expelled,
        ...(voteRecord.shot ? { specialNews: this.news } : {}),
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

    if (majority && !spared) voteRecord.exiled = leaders[0];
    else if (leaders.length > 1) voteRecord.tied = [...leaders];
    else if (!spared && leaders.length === 1) voteRecord.noMajority = true;
    const dead = new Set(this.dead);
    for (const id of this.powers.bitten ?? []) {
      if (!dead.has(id)) {
        this.event(id + ' เสียชีวิตจากรอยกัดแวมไพร์');
        this.eliminate(id, 'power', dead);
      }
    }
    this.powers.bitten = undefined;
    const extra = this.dead.slice(deathsBefore).filter(a => a !== voteRecord.exiled);
    if (extra.length && this.lastVerdict) {
      this.news += ' · เสียชีวิต ' + extra.join(', ');
      this.lastVerdict.specialNews = this.news;
    }
    this.currentRound().vote = voteRecord;
    this.choices = {};

    if (this.checkWinner()) {
      if (this.lastVerdict) this.lastVerdict.winner = this.winner;
      return;
    }
    if (this.powers.shooters?.length) this.beginHunt('night');
    else this.endDay();
  }

  private endDay() {
    this.powers.silenced = undefined;
    if (this.openingDay) this.openingDay = false;
    else this.round += 1;
    this.phase = 'night';
    this.beginNight();
    if (this.checkWinner() && this.lastVerdict) this.lastVerdict.winner = this.winner;
  }

  /** Everyone on the winning side once the game is over, the dead included. */
  winners(): string[] {
    if (this.phase !== 'end' || !this.winner) return [];
    const { lovers = [], cult = [], lost = [] } = this.powers;
    if (this.winner === 'lovers') return [...lovers];
    const excluded = new Set(lost);
    if (this.winner === 'cult') return cult.filter((id) => !excluded.has(id));
    for (const id of cult) excluded.add(id);
    const side = { villagers: 0, wolves: 1, vampires: 2, tanner: 4 }[this.winner];
    return Object.keys(this.roles).filter(
      (id) => teamOf(this.roles[id]) === side && !excluded.has(id),
    );
  }

  private checkWinner(): boolean {
    if (this.winner === 'tanner') {
      this.phase = 'end';
      return true;
    }
    // The hunter's shot can still change who wins.
    if (this.powers.shooters?.length) return false;
    const alive = this.alivePlayers();
    const wolves = alive.filter((id) => isWolf(this.roles[id])).length;
    const vampires = alive.filter(a => this.roles[a] === 'vampire').length;
    const lovers = new Set(this.powers.lovers);
    const cult = new Set(this.powers.cult);
    const bitten = new Set(this.powers.bitten);
    const team = (id: string) => cult.has(id) ? 3 : teamOf(this.roles[id]);
    if (alive.length === 2 && alive.every(a => lovers.has(a)) && team(alive[0]) !== team(alive[1])) {
      this.winner = 'lovers';
    } else if (alive.length && alive.every(a => cult.has(a))) {
      this.winner = 'cult';
    } else if (vampires && vampires * 2 >= alive.length) {
      this.winner = 'vampires';
    } else if (wolves && wolves * 2 >= alive.length) {
      this.winner = 'wolves';
    } else if (!wolves && !vampires && !alive.some(a => this.roles[a] === 'cult') &&
      !alive.some(a => a === this.powers.turn || bitten.has(a))) {
      this.winner = 'villagers';
    } else return false;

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
