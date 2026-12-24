import { describe, expect, it } from 'bun:test';
import { Game } from '../src/shared/game';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const table = (size: number) => Array.from({ length: size }, (_, index) => 'p' + index);

function playersWithRole(game: Game, role: string): string[] {
  return IDS.filter((id) => game.roles[id] === role);
}

function withRole(game: Game, ids: string[], role: string): string[] {
  return ids.filter((id) => game.roles[id] === role);
}

function townTargets(game: Game): string[] {
  return IDS.filter((id) => game.roles[id] !== 'wolf' && !game.dead.includes(id));
}

function advanceToVote(game: Game): void {
  if (game.phase === 'night') game.next(); // night -> dawn
  if (game.phase === 'dawn') game.next(); // dawn -> day
  if (game.phase === 'day') game.next(); // day -> vote
}

function everyoneVotesFor(game: Game, target: string): void {
  for (const id of IDS) {
    if (!game.dead.includes(id) && id !== target) game.choose(id, target);
  }
}

describe('Game', () => {
  it('requires unique, non-empty player IDs and deals the planned roles for eight', () => {
    expect(() => new Game([...IDS.slice(0, 7), IDS[0]])).toThrow();
    expect(() => new Game([...IDS.slice(0, 7), ''])).toThrow();

    const game = new Game(IDS);
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(Object.keys(game.roles)).toHaveLength(8);
    expect(playersWithRole(game, 'wolf')).toHaveLength(2);
    expect(playersWithRole(game, 'seer')).toHaveLength(1);
    expect(playersWithRole(game, 'doctor')).toHaveLength(1);
    expect(playersWithRole(game, 'villager')).toHaveLength(4);
  });

  it('seats six to twelve players, with two wolves up to eight and three from nine', () => {
    for (let size = 6; size <= 12; size += 1) {
      const ids = table(size);
      const game = new Game(ids, { openingDay: true });
      const wolves = size >= 9 ? 3 : 2;
      expect(Object.keys(game.roles)).toHaveLength(size);
      expect(withRole(game, ids, 'wolf')).toHaveLength(wolves);
      expect(withRole(game, ids, 'seer')).toHaveLength(1);
      expect(withRole(game, ids, 'doctor')).toHaveLength(1);
      expect(withRole(game, ids, 'villager')).toHaveLength(size - wolves - 2);
      // A saved game of any size comes back with its own roles.
      expect(Game.restore(game.snapshot()).snapshot()).toEqual(game.snapshot());
    }
    expect(() => new Game(table(3))).toThrow();
    expect(() => new Game(table(13))).toThrow();
  });

  it('plays to a villager win at both ends of the table', () => {
    for (const size of [6, 12]) {
      const ids = table(size);
      const game = new Game(ids, { openingDay: true });
      const wolves = ids.filter((id) => game.roles[id] === 'wolf');
      const exiled: string[] = [];
      // The village exiles one wolf per day; the nights stay quiet because nobody acts.
      for (const wolf of wolves) {
        expect(game.phase).toBe('day');
        game.next(); // day -> vote
        for (const voter of ids) {
          if (voter !== wolf && !game.dead.includes(voter)) game.choose(voter, wolf);
        }
        game.next(); // the vote
        exiled.push(wolf);
        if (game.phase === 'end') break;
        game.next(); // night -> dawn: nobody chose, so nobody else dies
        expect(game.dead).toEqual(exiled);
        game.next(); // dawn -> day
      }
      expect(game.phase).toBe('end');
      expect(game.winner).toBe('villagers');
      expect(game.dead).toEqual(wolves);
      expect(game.history).toHaveLength(wolves.length);
      // Nobody acts or advances past the end.
      expect(game.targets(ids[0])).toEqual([]);
      game.next();
      expect(game.phase).toBe('end');
    }
  });

  it('starts at night 1 by default', () => {
    const game = new Game(IDS);
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(game.dead).toEqual([]);
    expect(game.lastVerdict).toBeUndefined();
  });

  it('opens with a day and a vote before night 1 when asked', () => {
    const game = new Game(IDS, { openingDay: true });
    expect(game.phase).toBe('day');
    expect(game.round).toBe(1);
    expect(game.targets(IDS[0])).toEqual([]);

    game.next();
    expect(game.phase).toBe('vote');
    game.next();
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(game.lastVerdict?.kind).toBe('vote_none');
  });

  it('lets the doctor save the wolf target and gives the seer a private result', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const seer = playersWithRole(game, 'seer')[0];
    const victim = townTargets(game).find((id) => id !== doctor)!;
    const inspected = IDS.find((id) => id !== seer)!;

    for (const wolf of wolves) game.choose(wolf, victim);
    game.choose(doctor, victim);
    game.choose(seer, inspected);
    game.next();

    expect(game.phase).toBe('dawn');
    expect(game.dead).toEqual([]);
    expect(game.news).toContain('ไม่มีใครตาย');
    expect(game.info(seer)).toContain(inspected);
    expect(game.info(seer)).toContain(game.roles[inspected] === 'wolf' ? 'เป็นหมาป่า' : 'ไม่ใช่หมาป่า');
    expect(game.info(wolves[0])).toBe('');
    expect(game.choices).toEqual({});
  });

  it('bars the doctor from self-protection and from the same person two nights running', () => {
    const game = new Game(IDS);
    const doctor = playersWithRole(game, 'doctor')[0];
    const wolf = playersWithRole(game, 'wolf')[0];
    const otherWolf = playersWithRole(game, 'wolf')[1];
    const protectee = townTargets(game).find((id) => id !== doctor)!;

    expect(game.targets(doctor)).not.toContain(doctor);
    expect(game.targets(doctor)).toContain(protectee);
    expect(game.targets(wolf)).not.toContain(otherWolf);
    expect(game.targets(IDS.find((id) => game.roles[id] === 'villager')!)).toEqual([]);
    expect(() => game.choose(doctor, 'not-a-player')).toThrow();
    expect(() => game.choose(doctor, doctor)).toThrow();
    expect(() => game.choose(wolf, otherWolf)).toThrow();

    game.choose(doctor, protectee);
    advanceToVote(game);
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();

    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
    expect(game.targets(doctor)).not.toContain(protectee);
    expect(game.targets(doctor)).not.toContain(doctor);
    expect(() => game.choose(doctor, protectee)).toThrow();

    // Skipping a night clears the restriction.
    advanceToVote(game);
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();
    expect(game.round).toBe(3);
    expect(game.targets(doctor)).toContain(protectee);
  });

  it('lets the wolves, the seer and the doctor act on night 1 after the opening day', () => {
    const start = () => {
      const game = new Game(IDS, { openingDay: true });
      game.next(); // day -> vote
      game.next(); // vote -> night 1
      expect(game.phase).toBe('night');
      expect(game.round).toBe(1);
      return game;
    };
    const attack = (game: Game, victim: string) =>
      playersWithRole(game, 'wolf').forEach((wolf) => game.choose(wolf, victim));

    const unguarded = start();
    const [wolf] = playersWithRole(unguarded, 'wolf');
    const [seer] = playersWithRole(unguarded, 'seer');
    const [victim] = playersWithRole(unguarded, 'villager');
    attack(unguarded, victim);
    unguarded.choose(seer, wolf);
    unguarded.next();
    expect(unguarded.dead).toEqual([victim]);
    expect(unguarded.info(seer)).toBe(`${wolf}: เป็นหมาป่า`);

    const guarded = start();
    const [saved] = playersWithRole(guarded, 'villager');
    attack(guarded, saved);
    guarded.choose(playersWithRole(guarded, 'doctor')[0], saved);
    guarded.next();
    expect(guarded.dead).toEqual([]);
    expect(guarded.history[1].night?.saved).toBe(true);
  });

  it('exiles only a player with more than half of the ballots cast', () => {
    const vote = (ballots: Record<string, string>) => {
      const game = new Game(IDS);
      advanceToVote(game);
      for (const [voter, target] of Object.entries(ballots)) game.choose(voter, target);
      game.next();
      return game;
    };

    // 3 of 4 ballots: majority.
    let game = vote({ a: 'h', b: 'h', c: 'h', d: 'g', e: 'abstain', f: 'abstain' });
    expect(game.lastVerdict?.kind).toBe('vote_exile');
    expect(game.dead).toEqual(['h']);

    // 2 of 4 ballots is only half: a tie for the lead or not, nobody goes.
    game = vote({ a: 'h', b: 'h', c: 'g', d: 'f' });
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.lastVerdict?.noMajority).toBe(true);
    expect(game.dead).toEqual([]);

    // A plain tie.
    game = vote({ a: 'h', b: 'h', c: 'g', d: 'g' });
    expect(game.runoff).toEqual(['h', 'g']);
    for (const [voter, target] of [['a', 'h'], ['b', 'g']]) game.choose(voter, target);
    game.next();
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.lastVerdict?.tiedIds?.sort()).toEqual(['g', 'h']);
    expect(game.lastVerdict?.noMajority).toBeUndefined();

    // A lone ballot is a majority of one.
    game = vote({ a: 'h', b: 'abstain' });
    expect(game.dead).toEqual(['h']);
  });

  it('does not kill on tied or missing wolf votes', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const targets = game.targets(wolves[0]);
    game.choose(wolves[0], targets[0]);
    game.choose(wolves[1], targets[1]);
    game.next();
    expect(game.dead).toEqual([]);

    advanceToVote(game);
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();
    expect(game.phase).toBe('night');

    game.next();
    expect(game.dead).toEqual([]);
    expect(game.news).toContain('ไม่มีใครตาย');
  });

  it('votes nobody out when the second ballot ties as well', () => {
    const game = new Game(IDS);
    advanceToVote(game);
    const [first, second] = IDS;
    const voters = IDS.filter((id) => id !== first && id !== second);
    const split = () => voters.forEach((id, index) => game.choose(id, index < 3 ? first : second));
    split();
    game.next();
    expect(game.phase).toBe('vote');
    expect(game.round).toBe(1);
    expect(game.lastVerdict?.kind).toBe('dawn_safe');
    expect(game.news).toContain('โหวตใหม่');

    split();
    game.next();
    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
    expect(game.dead).toEqual([]);
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.lastVerdict?.tiedIds).toEqual([first, second]);
    expect(game.news).toContain('คะแนนเสมอ');
  });

  it('settles a tie with one more ballot between the tied players', () => {
    let game = new Game(IDS);
    advanceToVote(game);
    const [first, second, third] = IDS;
    const voters = IDS.filter((id) => id !== first && id !== second);
    voters.forEach((id, index) => game.choose(id, index < 3 ? first : second));
    game.next();

    expect(game.choices).toEqual({});
    expect(game.targets(third)).toEqual([first, second, 'abstain']);
    expect(game.targets(first)).toEqual([second, 'abstain']);
    expect(() => game.choose(first, third)).toThrow();

    // The second ballot survives a restart.
    game = Game.restore(game.snapshot());
    expect(game.runoff).toEqual([first, second]);
    voters.forEach((id) => game.choose(id, first));
    game.next();
    expect(game.dead).toEqual([first]);
    expect(game.lastVerdict?.kind).toBe('vote_exile');
    expect(game.runoff).toBeUndefined();
    expect(game.history[0].firstVote?.tied).toEqual([first, second]);
    expect(game.history[0].vote?.exiled).toBe(first);
  });

  it('keeps the second ballot open when a tied player leaves', () => {
    const game = new Game(IDS);
    advanceToVote(game);
    const villagers = playersWithRole(game, 'villager');
    const [first, second, voter, other] = villagers;
    game.choose(voter, first);
    game.choose(other, second);
    game.next();
    game.forfeit(first);
    expect(game.targets(voter)).toEqual([second, 'abstain']);
    game.next();
    expect(game.phase).toBe('night');
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.dead).toEqual([first]);
  });

  it('allows abstentions with no exile and starts the next round', () => {
    const game = new Game(IDS);
    advanceToVote(game);
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();

    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
    expect(game.dead).toEqual([]);
  });

  it('ends with a villager win after the last wolf is voted out', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');

    advanceToVote(game);
    everyoneVotesFor(game, wolves[0]);
    game.next();
    expect(game.phase).toBe('night');
    expect(game.winner).toBe('');

    advanceToVote(game);
    everyoneVotesFor(game, wolves[1]);
    game.next();
    expect(game.phase).toBe('end');
    expect(game.winner).toBe('villagers');
  });

  it('ends with a wolf win when the wolves equal the remaining town', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');

    for (let round = 0; round < 2; round += 1) {
      const victim = townTargets(game)[0];
      wolves.forEach((id) => game.choose(id, victim));
      game.next(); // wolf kill
      advanceToVote(game);
      const exile = townTargets(game)[0];
      everyoneVotesFor(game, exile);
      game.next(); // town exile
    }

    expect(game.phase).toBe('end');
    expect(game.winner).toBe('wolves');
    expect(game.dead).toHaveLength(4);
  });

  it('does not accept actions from dead players or advance past the end', () => {
    const game = new Game(IDS);
    game.dead.push(IDS[0]);
    expect(game.targets(IDS[0])).toEqual([]);

    const wolves = playersWithRole(game, 'wolf');
    game.dead.push(...wolves);
    game.next();
    expect(game.phase).toBe('end');
    expect(game.winner).toBe('villagers');
    game.next();
    expect(game.phase).toBe('end');
  });

  it('records structured round verdicts for dawn, tie, exile, and winner', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const victim = townTargets(game)[0];

    // Dawn kill
    wolves.forEach((w) => game.choose(w, victim));
    game.next();
    expect(game.lastVerdict).toEqual({
      seq: 1,
      kind: 'dawn_kill',
      round: 1,
      targetId: victim,
    });
    expect(game.fate[victim]).toBe('wolf');

    // Advance to vote and tie: nobody is exiled
    game.next(); // dawn -> day
    game.next(); // day -> vote
    const candidates = IDS.filter((id) => id !== victim);
    const [p1, p2, p3, p4, p5, p6, p7] = candidates;
    for (let ballot = 0; ballot < 2; ballot++) {
      game.choose(p3, p1);
      game.choose(p4, p1);
      game.choose(p5, p2);
      game.choose(p6, p2);
      game.choose(p7, 'abstain');
      game.choose(p1, 'abstain');
      game.choose(p2, 'abstain');
      game.next();
    }
    expect(game.lastVerdict?.seq).toBe(2);
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.lastVerdict?.round).toBe(1);
    expect(game.lastVerdict?.tiedIds).toEqual([p1, p2]);
    expect(game.lastVerdict?.abstainCount).toBe(3);
    expect(game.lastVerdict?.tally).toEqual([
      { id: p1, votes: 2 },
      { id: p2, votes: 2 },
    ]);

    // Night 2 doctor save -> dawn_safe
    const saveVictim = townTargets(game).find((id) => id !== doctor)!;
    wolves.forEach((w) => game.choose(w, saveVictim));
    if (!game.dead.includes(doctor)) game.choose(doctor, saveVictim);
    game.next();
    if (!game.dead.includes(doctor)) {
      expect(game.lastVerdict?.kind).toBe('dawn_safe');
      expect(game.lastVerdict?.round).toBe(2);
      expect(game.lastVerdict?.targetId).toBeUndefined();
    }

    // Exile both wolves to trigger winner on verdict
    game.next(); // dawn -> day
    game.next(); // day -> vote
    everyoneVotesFor(game, wolves[0]);
    game.next();
    expect(game.lastVerdict?.kind).toBe('vote_exile');
    expect(game.lastVerdict?.targetId).toBe(wolves[0]);
    expect(game.fate[wolves[0]]).toBe('vote');
    expect(game.lastVerdict?.tally?.[0]).toEqual({
      id: wolves[0],
      votes: IDS.filter((id) => !game.dead.includes(id)).length,
    });

    advanceToVote(game);
    everyoneVotesFor(game, wolves[1]);
    game.next();
    expect(game.lastVerdict?.kind).toBe('vote_exile');
    expect(game.lastVerdict?.winner).toBe('villagers');
  });

  it('forfeit removes a player for good and can end the game', () => {
    const game = new Game(IDS);
    const [wolfA, wolfB] = playersWithRole(game, 'wolf');
    const villager = townTargets(game)[0];
    game.choose(wolfA, villager);
    expect(game.forfeit(wolfA)).toBe(true);
    expect(game.dead).toContain(wolfA);
    expect(game.fate[wolfA]).toBe('left');
    expect(game.choices[wolfA]).toBeUndefined();
    expect(game.forfeit(wolfA)).toBe(false);
    expect(game.targets(wolfA)).toEqual([]);
    expect(game.phase).toBe('night');
    expect(game.forfeit(wolfB)).toBe(true);
    expect(game.phase).toBe('end');
    expect(game.winner).toBe('villagers');
    expect(game.forfeit(villager)).toBe(false);
  });

  it('keeps a per-round history for the GM', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const seer = playersWithRole(game, 'seer')[0];
    const victim = playersWithRole(game, 'villager')[0];

    expect(game.history).toEqual([{ round: 1 }]);

    const inspected = IDS.find((id) => id !== seer && id !== victim)!;
    const protectee = IDS.find((id) => id !== doctor && id !== victim)!;
    for (const wolf of wolves) game.choose(wolf, victim);
    game.choose(doctor, protectee);
    game.choose(seer, inspected);
    game.next();
    expect(game.history[0].night).toStrictEqual({
      wolves: wolves.map((id) => ({ id, target: victim })),
      doctor: { id: doctor, target: protectee },
      seer: { id: seer, target: inspected, wolf: game.roles[inspected] === 'wolf' },
      killed: victim,
    });

    game.next(); // dawn -> day
    game.next(); // day -> vote
    const voters = IDS.filter((id) => !game.dead.includes(id) && id !== wolves[0] && id !== doctor && id !== seer);
    voters.forEach((id) => game.choose(id, wolves[0]));
    game.choose(doctor, 'abstain');
    game.next();
    expect(game.history[0].vote).toStrictEqual({
      votes: voters.map((id) => ({ id, target: wolves[0] })),
      abstained: [doctor],
      skipped: IDS.filter((id) => id === seer || id === wolves[0]),
      exiled: wolves[0],
    });
    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
    expect(game.history).toHaveLength(1);

    const villager2 = playersWithRole(game, 'villager').find((id) => id !== victim)!;
    game.forfeit(villager2);
    expect(game.history[1]).toStrictEqual({ round: 2, left: [villager2] });

    const wolf = wolves[1];
    const target = IDS.find((id) => !game.dead.includes(id) && id !== doctor && id !== seer && game.roles[id] !== 'wolf')!;
    game.choose(wolf, target);
    game.choose(seer, doctor);
    game.next();
    expect(game.history[1].night).toStrictEqual({
      wolves: [{ id: wolf, target }],
      doctor: { id: doctor },
      seer: { id: seer, target: doctor, wolf: false },
      killed: target,
    });
  });

  it('records tied wolf votes and a tied vote in the history', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const seer = playersWithRole(game, 'seer')[0];

    const targets = game.targets(wolves[0]);
    game.choose(wolves[0], targets[0]);
    game.choose(wolves[1], targets[1]);
    game.next();
    expect(game.history[0].night).toStrictEqual({
      wolves: [
        { id: wolves[0], target: targets[0] },
        { id: wolves[1], target: targets[1] },
      ],
      doctor: { id: doctor },
      seer: { id: seer },
      tie: [targets[0], targets[1]],
    });

    advanceToVote(game);
    const [first, second] = IDS;
    const voters = IDS.filter((id) => id !== first && id !== second);
    voters.forEach((id, index) => game.choose(id, index < 3 ? first : second));
    game.next();
    expect(game.history[0].vote).toBeUndefined();
    expect(game.history[0].firstVote).toStrictEqual({
      votes: voters.map((id, index) => ({ id, target: index < 3 ? first : second })),
      abstained: [],
      skipped: IDS.filter((id) => id === first || id === second),
      tied: [first, second],
    });
  });

  it('keeps the opening vote in its own history record', () => {
    const game = new Game(IDS, { openingDay: true });
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const seer = playersWithRole(game, 'seer')[0];

    expect(game.history).toStrictEqual([{ round: 1, opening: true }]);

    game.next(); // day -> vote
    everyoneVotesFor(game, wolves[0]);
    game.next();
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(game.history).toStrictEqual([
      {
        round: 1,
        opening: true,
        vote: {
          votes: IDS.filter((id) => id !== wolves[0]).map((id) => ({ id, target: wolves[0] })),
          abstained: [],
          skipped: [wolves[0]],
          exiled: wolves[0],
        },
      },
    ]);

    const victim = playersWithRole(game, 'villager')[0];
    game.choose(wolves[1], victim);
    game.next();
    expect(game.history).toStrictEqual([
      {
        round: 1,
        opening: true,
        vote: {
          votes: IDS.filter((id) => id !== wolves[0]).map((id) => ({ id, target: wolves[0] })),
          abstained: [],
          skipped: [wolves[0]],
          exiled: wolves[0],
        },
      },
      {
        round: 1,
        night: {
          wolves: [{ id: wolves[1], target: victim }],
          doctor: { id: doctor },
          seer: { id: seer },
          killed: victim,
        },
      },
    ]);
  });

  it('records a night without choices and a vote without a majority', () => {
    const game = new Game(IDS, { openingDay: true });

    game.next(); // day -> vote
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();
    expect(game.phase).toBe('night');
    game.next();
    expect(game.history[1]).toStrictEqual({
      round: 1,
      night: {
        wolves: playersWithRole(game, 'wolf').map((id) => ({ id })),
        doctor: { id: playersWithRole(game, 'doctor')[0] },
        seer: { id: playersWithRole(game, 'seer')[0] },
      },
    });
    expect(game.dead).toEqual([]);

    game.next(); // dawn -> day
    game.next(); // day -> vote
    // Four ballots and only two for the leader: not more than half, so nobody is exiled.
    const [a, b, c, d, e, f, g, h] = IDS;
    game.choose(d, a);
    game.choose(e, a);
    game.choose(f, b);
    game.choose(g, c);
    [a, b, c, h].forEach((id) => game.choose(id, 'abstain'));
    game.next();
    expect(game.history[1].vote).toStrictEqual({
      votes: [
        { id: d, target: a },
        { id: e, target: a },
        { id: f, target: b },
        { id: g, target: c },
      ],
      abstained: [a, b, c, h],
      skipped: [],
      noMajority: true,
    });
    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
  });

  it('keeps a choice whose target left mid-phase and skips a dead role', () => {
    const game = new Game(IDS);
    const wolves = playersWithRole(game, 'wolf');
    const doctor = playersWithRole(game, 'doctor')[0];
    const seer = playersWithRole(game, 'seer')[0];
    const villagers = playersWithRole(game, 'villager');
    const [victim, leaver, gone, last] = villagers;
    expect(game.targets(victim)).toEqual([]);

    // The doctor saves the wolves' target, one wolf sits out, and the seer's target leaves.
    game.choose(wolves[0], victim);
    game.choose(doctor, victim);
    game.choose(seer, leaver);
    game.forfeit(leaver);
    game.next();
    expect(game.history[0]).toStrictEqual({
      round: 1,
      night: {
        wolves: [{ id: wolves[0], target: victim }, { id: wolves[1] }],
        doctor: { id: doctor, target: victim },
        seer: { id: seer, target: leaver },
        saved: true,
      },
      left: [leaver],
    });
    expect(game.info(seer)).toBe('');

    // A ballot for a player who leaves before the count is still shown.
    game.next(); // dawn -> day
    game.next(); // day -> vote
    game.choose(victim, gone);
    game.choose(doctor, 'abstain');
    game.forfeit(gone);
    game.next();
    expect(game.history[0].vote).toStrictEqual({
      votes: [{ id: victim, target: gone }],
      abstained: [doctor],
      skipped: IDS.filter((id) => !game.dead.includes(id) && id !== doctor && id !== victim),
    });

    // A dead seer leaves no entry the following night.
    game.forfeit(seer);
    expect(game.history[1].left).toEqual([seer]);
    wolves.forEach((id) => game.choose(id, victim));
    game.choose(doctor, last);
    game.next();
    expect(game.history[1].night).toStrictEqual({
      wolves: wolves.map((id) => ({ id, target: victim })),
      doctor: { id: doctor, target: last },
      killed: victim,
    });
  });

  it('files a forfeit under the opening vote or under the round that follows', () => {
    const early = new Game(IDS, { openingDay: true });
    early.forfeit(IDS[0]);
    expect(early.history).toStrictEqual([{ round: 1, opening: true, left: [IDS[0]] }]);

    const late = new Game(IDS, { openingDay: true });
    late.next(); // day -> vote
    for (const id of IDS) late.choose(id, 'abstain');
    late.next(); // -> night 1
    late.forfeit(IDS[0]);
    expect(late.history).toStrictEqual([
      { round: 1, opening: true, vote: { votes: [], abstained: IDS, skipped: [] } },
      { round: 1, left: [IDS[0]] },
    ]);
  });
});
