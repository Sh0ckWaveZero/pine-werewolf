import { describe, expect, it } from 'bun:test';
import { Game } from '../src/shared/game';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function playersWithRole(game: Game, role: string): string[] {
  return IDS.filter((id) => game.roles[id] === role);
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
  it('requires exactly eight unique player IDs and deals the planned roles', () => {
    expect(() => new Game(IDS.slice(0, 7))).toThrow();
    expect(() => new Game([...IDS.slice(0, 7), IDS[0]])).toThrow();

    const game = new Game(IDS);
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(Object.keys(game.roles)).toHaveLength(8);
    expect(playersWithRole(game, 'wolf')).toHaveLength(2);
    expect(playersWithRole(game, 'seer')).toHaveLength(1);
    expect(playersWithRole(game, 'doctor')).toHaveLength(1);
    expect(playersWithRole(game, 'villager')).toHaveLength(4);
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
    expect(game.news).toContain('ไม่มีผู้เสียชีวิต');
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

  it('keeps night 1 quiet when the introduction rule is on', () => {
    const game = new Game(IDS, { openingDay: true, quietFirstNight: true });
    expect(game.quietNight).toBe(false);
    game.next(); // day -> vote
    game.next(); // vote -> night 1
    expect(game.phase).toBe('night');
    expect(game.round).toBe(1);
    expect(game.quietNight).toBe(true);
    for (const id of IDS) expect(game.targets(id)).toEqual([]);
    const wolf = playersWithRole(game, 'wolf')[0];
    expect(() => game.choose(wolf, townTargets(game)[0])).toThrow();

    game.next(); // night -> dawn
    expect(game.dead).toEqual([]);
    expect(game.lastVerdict?.kind).toBe('dawn_safe');
    game.next(); // dawn -> day
    game.next(); // day -> vote
    for (const id of IDS) game.choose(id, 'abstain');
    game.next();
    expect(game.round).toBe(2);
    expect(game.quietNight).toBe(false);
    expect(game.targets(wolf).length).toBeGreaterThan(0);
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
    expect(game.news).toContain('ไม่มีผู้เสียชีวิต');
  });

  it('votes nobody out on a tie, with no runoff', () => {
    const game = new Game(IDS);
    advanceToVote(game);
    const [first, second] = IDS;
    const voters = IDS.filter((id) => id !== first && id !== second);
    voters.forEach((id, index) => game.choose(id, index < 3 ? first : second));

    game.next();
    expect(game.phase).toBe('night');
    expect(game.round).toBe(2);
    expect(game.dead).toEqual([]);
    expect(game.lastVerdict?.kind).toBe('vote_none');
    expect(game.lastVerdict?.tiedIds).toEqual([first, second]);
    expect(game.news).toContain('คะแนนเสมอ');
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
    game.choose(p3, p1);
    game.choose(p4, p1);
    game.choose(p5, p2);
    game.choose(p6, p2);
    game.choose(p7, 'abstain');
    game.choose(p1, 'abstain');
    game.choose(p2, 'abstain');
    game.next();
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
});
