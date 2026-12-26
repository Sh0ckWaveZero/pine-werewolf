import { test, expect } from 'bun:test';
import { Game, type Role } from '../src/shared/game';
import { phaseGuide } from '../src/client/phase-guide';
import { roleCountsFor } from '../src/shared/roles';

function table(...roles: Role[]) {
  const g = new Game(roles.map((_, i) => 'p' + i), { rules: 'original' });
  roles.forEach((r, i) => (g.roles['p' + i] = r));
  return g;
}
const reload = (g: Game) => Game.restore(g.snapshot());
function vote(g: Game, target: string) {
  while (g.phase !== 'vote') g.next();
  for (const id of Object.keys(g.roles)) if (g.targets(id).includes(target)) g.choose(id, target);
  g.next();
}

test('the pack kills only when every living wolf names the same target', () => {
  const roles: Role[] = ['wolf', 'wolf', 'villager', 'villager', 'villager', 'villager'];
  const split = table(...roles);
  split.choose('p0', 'p2');
  split.choose('p1', 'p3');
  split.next();
  expect(split.dead).toEqual([]);
  expect(split.history[0].night?.tie).toEqual(['p2', 'p3']);

  const silent = table(...roles);
  silent.choose('p0', 'p2');
  silent.next();
  expect(silent.dead).toEqual([]);

  const agreed = table(...roles);
  agreed.choose('p0', 'p2');
  agreed.choose('p1', 'p2');
  agreed.next();
  expect(agreed.dead).toEqual(['p2']);
});

test('after the cub dies the pack may take two victims', () => {
  const g = table('wolf', 'cub', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager');
  vote(g, 'p1');
  expect(g.phase).toBe('night');
  g.choose('p0', 'p2');
  g.choose('p0', 'p3');
  g.next();
  expect([...g.dead].sort()).toEqual(['p1', 'p2', 'p3']);
});

test('the second attack skips a cursed lover who already died with the first victim', () => {
  const g = table('wolf', 'cub', 'villager', 'cursed', 'villager', 'villager', 'villager', 'villager');
  vote(g, 'p1');
  g.powers.lovers = ['p2', 'p3'];
  // The latest choice resolves first. The previous choice becomes secondPrey.
  g.choose('p0', 'p3');
  g.choose('p0', 'p2');
  g.next();
  expect(g.dead).toEqual(['p1', 'p2', 'p3']);
  expect(g.fate.p3).toBe('power');
  expect(g.powers.turn).toBeUndefined();
});

test('the witch wakes after the pack, sees the prey and may use both potions, across a restore', () => {
  let g = table('wolf', 'witch', 'villager', 'villager', 'villager', 'villager');
  expect(g.targets('p1')).toEqual([]);
  g.choose('p0', 'p2');
  g.next();
  expect(g.phase).toBe('night');
  g = reload(g);
  expect(g.targets('p0')).toEqual([]);
  expect(g.healable('p1')).toEqual(['p2']);
  expect(g.healable('p3')).toEqual([]);
  g.heal('p3', 'p2');
  expect(g.powers.heal).toBeUndefined();
  g.heal('p1', 'p2');
  g.choose('p1', 'p3');
  g.next();
  expect(g.phase).toBe('dawn');
  expect(g.dead).toEqual(['p3']);

  while (g.phase !== 'night') g.next();
  g.choose('p0', 'p2');
  g.next();
  expect(g.healable('p1')).toEqual([]);
  expect(g.targets('p1')).toEqual([]);
  g.next();
  expect(g.dead).toEqual(['p3', 'p2']);
});

test('potions are never spent on their own, and a dead witch is still called', () => {
  const g = table('wolf', 'witch', 'villager', 'villager', 'villager', 'villager');
  g.choose('p0', 'p1');
  g.next();
  g.next();
  expect(g.dead).toEqual(['p1']);
  while (g.phase !== 'night') g.next();
  g.next();
  expect(g.phase).toBe('night');
  expect(g.powers.brew).toBe(true);
  g.next();
  expect(g.powers.brew).toBeUndefined();
  expect(g.round).toBe(2);
  expect(g.history[1].night).toBeDefined();
});

test('the witch turn never reveals the face-down card of the Drunk', () => {
  for (const reserve of ['witch', 'villager'] as Role[]) {
    const ids = Array.from({ length: 8 }, (_, i) => 'p' + i);
    let g = new Game(ids, {
      rules: 'original',
      counts: { ...roleCountsFor(8), seer: 0, doctor: 0, wolf: 1, drunk: 1, villager: 6 },
    });
    g.powers.reserve = reserve;
    for (let night = 1; night <= 4; night++) {
      expect(g.phase).toBe('night');
      g.next();
      expect(g.powers.brew).toBe(true);
      g = reload(g);
      g.next();
      expect(g.phase).toBe('dawn');
      while (g.phase !== 'night') g.next();
    }
  }
});

test('a wolf who quits during the witch turn does not turn a split into a kill', () => {
  const g = table('wolf', 'wolf', 'witch', 'villager', 'villager', 'villager', 'villager');
  g.choose('p0', 'p3');
  g.choose('p1', 'p4');
  g.next();
  g.forfeit('p1');
  g.next();
  expect(g.dead).toEqual(['p1']);
});

test('the bodyguard stops poison as well as the pack', () => {
  const g = table('wolf', 'witch', 'doctor', 'villager', 'villager', 'villager');
  g.choose('p2', 'p3');
  g.next();
  g.choose('p1', 'p3');
  g.next();
  expect(g.dead).toEqual([]);
});

test('a hunter killed at parity can still shoot the last wolf at dawn, across a restore', () => {
  let g = table('wolf', 'hunter', 'villager', 'villager');
  g.forfeit('p3');
  expect(g.targets('p1')).toEqual([]);
  g.choose('p0', 'p1');
  g.next();
  expect(g.phase).toBe('dawn');
  expect(g.winner).toBe('');
  g.next();
  expect(g.phase).toBe('hunt');
  g = reload(g);
  expect(g.shooter).toBe('p1');
  expect(g.targets('p2')).toEqual([]);
  g.choose('p1', 'p0');
  g.next();
  expect(g.winner).toBe('villagers');
  expect(g.lastVerdict?.winner).toBe('villagers');
});

test('a hunter who does not shoot at parity leaves the win to the wolves', () => {
  const g = table('wolf', 'hunter', 'villager', 'villager');
  g.forfeit('p3');
  g.choose('p0', 'p1');
  g.next();
  g.next();
  g.next();
  expect(g.winner).toBe('wolves');
  // The table needs a fresh card to learn who won.
  expect(g.lastVerdict).toMatchObject({ seq: 2, kind: 'hunt_none', winner: 'wolves' });
});

test('the witch is told what to do on every part of the night', () => {
  const guide = (more: object) => phaseGuide({
    phase: 'night', gm: false, dead: false, role: 'witch', original: true, ready: true, paused: false,
    choiceName: '', playerCount: 8, seats: 8, ...more,
  });
  expect(guide({ called: 'หมาป่า' })).toMatchObject({ tone: 'wait', title: 'หลับตา' });
  expect(guide({ stage: 'witch', hasPrey: true })).toMatchObject({ tone: 'act', title: 'แม่มด เลือกใช้ยา' });
  expect(guide({ stage: 'witch', role: 'villager' }).tone).toBe('wait');
});

test('a voted-out hunter shoots before the next night begins', () => {
  const g = table('wolf', 'hunter', 'villager', 'villager', 'villager', 'villager');
  vote(g, 'p1');
  expect(g.phase).toBe('hunt');
  expect(g.round).toBe(1);
  g.choose('p1', 'p2');
  g.next();
  expect(g.phase).toBe('night');
  expect(g.round).toBe(2);
  expect(g.dead).toEqual(['p1', 'p2']);
  expect(g.history[0].events).toContain('นายพราน p1 ยิง p2');
});

test('the hunter cannot shoot the player the hag sent away', () => {
  const g = table('wolf', 'hunter', 'hag', 'villager', 'villager', 'villager');
  g.choose('p0', 'p1');
  g.choose('p2', 'p3');
  g.next();
  g.next();
  expect(g.targets('p1')).not.toContain('p3');
  expect(g.targets('p1')).toContain('p4');
});

test('with vampires alive the hunter takes the nearest one instead of choosing', () => {
  const g = table('wolf', 'villager', 'vampire', 'villager', 'hunter', 'villager', 'villager', 'villager', 'vampire', 'villager');
  g.choose('p0', 'p4');
  g.next();
  expect(g.dead).toEqual(['p4', 'p2']);
  g.next();
  expect(g.phase).toBe('day');
});

test('a diseased meal silently spoils the next hunt', () => {
  const g = table('wolf', 'diseased', 'villager', 'villager', 'villager', 'villager');
  g.choose('p0', 'p1');
  g.next();
  while (g.phase !== 'night') g.next();
  expect(g.targets('p0')).toContain('p2');
  expect(g.info('p0')).toBe('');
  g.choose('p0', 'p2');
  g.next();
  expect(g.dead).toEqual(['p1']);
});

test('the spellcaster may silence themselves but nobody twice', () => {
  const g = table('wolf', 'spellcaster', 'villager', 'villager', 'villager');
  g.choose('p1', 'p1');
  g.next();
  expect(g.powers.silenced).toBe('p1');
  while (g.phase !== 'night') g.next();
  expect(g.targets('p1')).not.toContain('p1');
  expect(g.targets('p1')).toContain('p2');
});

test('the tanner wins by any death, but not by quitting or by the society’s sentence', () => {
  const eaten = table('wolf', 'tanner', 'villager', 'villager', 'villager');
  eaten.choose('p0', 'p1');
  eaten.next();
  expect(eaten.winner).toBe('tanner');

  const quit = table('wolf', 'tanner', 'villager', 'villager', 'villager');
  quit.forfeit('p1');
  expect(quit.winner).toBe('');

  const sentenced = table('wolf', 'tanner', 'mason', 'mason', 'villager', 'villager');
  sentenced.next();
  sentenced.accuse('p1');
  while (sentenced.phase !== 'night') sentenced.next();
  sentenced.powers.jury = { p2: true, p3: true };
  sentenced.next();
  expect(sentenced.dead).toEqual(['p1']);
  expect(sentenced.winner).toBe('');
});

test('the seer spots vampires without naming them', () => {
  const g = table('wolf', 'seer', 'vampire', 'villager', 'villager');
  g.choose('p1', 'p2');
  g.next();
  expect(g.info('p1')).toBe('p2: เป็นหมาป่าหรือแวมไพร์');
});

test('an exile needs more than half of everyone who may vote', () => {
  const g = table('wolf', 'villager', 'villager', 'villager', 'villager', 'villager');
  while (g.phase !== 'vote') g.next();
  for (const id of ['p1', 'p2', 'p3']) g.choose(id, 'p0');
  g.next();
  expect(g.dead).toEqual([]);
  while (g.phase !== 'vote') g.next();
  for (const id of ['p1', 'p2', 'p3', 'p4']) g.choose(id, 'p0');
  g.next();
  expect(g.winner).toBe('villagers');
});

test('a game saved without a rules field keeps the classic rules', () => {
  const g = table('wolf', 'wolf', 'witch', 'villager', 'villager', 'villager', 'villager');
  const { rules: _, ...old } = g.snapshot();
  const h = Game.restore(old);
  expect(h.rules).toBe('classic');
  h.choose('p0', 'p3');
  h.next();
  expect(h.phase).toBe('dawn');
  expect(h.powers.healed).toBe(true);
});

test('the winners are the whole winning side, dead or alive, and only once the game is over', () => {
  const g = table('wolf', 'minion', 'villager', 'villager', 'seer');
  g.forfeit('p1');
  g.forfeit('p2');
  expect(g.winners()).toEqual([]);
  g.forfeit('p3');
  expect(g.winner).toBe('wolves');
  expect(g.winners()).toEqual(['p0', 'p1']);

  const eaten = table('wolf', 'tanner', 'villager', 'villager', 'villager');
  eaten.choose('p0', 'p1');
  eaten.next();
  expect(eaten.winners()).toEqual(['p1']);

  const cult = table('wolf', 'villager', 'villager', 'villager', 'cult');
  cult.powers.cult = ['p1', 'p4'];
  cult.forfeit('p0');
  cult.forfeit('p2');
  cult.forfeit('p3');
  expect(cult.winner).toBe('cult');
  expect(cult.winners()).toEqual(['p1', 'p4']);
});
