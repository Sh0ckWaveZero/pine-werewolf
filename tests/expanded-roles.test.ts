import { expect, test } from 'bun:test';
import { Game } from '../src/shared/game';
import { decks, isWolf, ROLES, type Role } from '../src/shared/roles';

function setup(...roles: Role[]) {
  const game = new Game(roles.map((_, i) => 'p' + i));
  roles.forEach((role, i) => (game.roles['p' + i] = role));
  return game;
}

test('all 72 deck sizes deal exactly the requested seats and include all 28 roles overall', () => {
  const seen = new Set<Role>();
  for (const deck of decks.keys())
    for (let size = 4; size <= 12; size++) {
      const game = new Game(
        Array.from({ length: size }, (_, i) => 'p' + i),
        { deck },
      );
      const roles = Object.values(game.roles);
      expect(roles).toHaveLength(size);
      if (game.powers.reserve) {
        seen.add(game.powers.reserve);
        expect(roles.some(isWolf)).toBe(true);
      } else expect(roles.filter(isWolf)).toHaveLength(size < 6 ? 1 : size < 9 ? 2 : 3);
      expect(roles.filter((r) => r === 'mason').length).not.toBe(1);
      expect(Game.restore(game.snapshot()).roles).toEqual(game.roles);
      roles.forEach((r) => seen.add(r));
    }
  expect(seen.size).toBe(28);
  expect(seen).toEqual(new Set(ROLES));
});

test('seer deception and apprentice succession', () => {
  const g = setup('wolfman', 'lycan', 'seer', 'apprentice', 'villager');
  expect(g.targets('p3')).toEqual([]);
  g.choose('p2', 'p1');
  g.choose('p0', 'p2');
  g.next();
  expect(g.info('p2')).toBe('p1: เป็นหมาป่า');
  g.next();
  g.next();
  g.next();
  g.choose('p3', 'p0');
  g.next();
  expect(g.info('p3')).toBe('p0: ไม่ใช่หมาป่า');
});

test('private knowledge and mystic see true roles', () => {
  const g = setup('wolfman', 'mystic', 'mason', 'mason', 'minion', 'spellcaster');
  expect(g.info('p2')).toContain('p3');
  expect(g.info('p4')).toContain('p0');
  expect(g.info('p0')).toBe('');
  g.choose('p1', 'p0');
  g.choose('p5', 'p2');
  g.next();
  expect(g.info('p1')).toBe('p0: หมาป่าพราง');
  expect(g.powers.silenced).toBe('p2');
  g.next();
  g.next();
  g.next();
  expect(g.powers.silenced).toBeUndefined();
});

test('witch spends one heal and one poison across reconnect', () => {
  const g = setup('wolf', 'witch', 'villager', 'villager', 'villager');
  g.choose('p0', 'p2');
  g.choose('p1', 'p3');
  g.next();
  expect(g.dead).toEqual(['p3']);
  const h = Game.restore(g.snapshot());
  h.next();
  h.next();
  h.next();
  expect(h.targets('p1')).toEqual([]);
  h.choose('p0', 'p2');
  h.next();
  expect(h.dead).toContain('p2');
});

test('mayor breaks tie, prince survives once, tanner wins only on exile', () => {
  const g = setup('wolf', 'prince', 'mayor', 'tanner', 'villager');
  for (const id of ['p1', 'p1', 'p3']) {
    g.phase = 'vote';
    g.choose('p2', id);
    g.choose('p0', 'p2');
    g.next();
    expect(g.lastVerdict?.tally?.[0].votes).toBe(2);
    if (g.dead.length === 0) expect(g.powers.immuneUsed).toBe(true);
  }
  expect(g.dead).toEqual(['p1', 'p3']);
  expect(g.winner).toBe('tanner');
});

test('hunter shoots a marked cub, surviving wolves can split their next hunt', () => {
  const g = setup(
    'wolf',
    'cub',
    'wolfman',
    'hunter',
    'villager',
    'villager',
    'villager',
    'villager',
    'villager',
  );
  expect(g.targets('p0')).not.toContain('p2');
  g.choose('p0', 'p3');
  g.choose('p3', 'p1');
  g.next();
  expect(g.dead).toEqual(['p3', 'p1']);
  g.next();
  g.next();
  g.next();
  g.choose('p0', 'p4');
  g.choose('p2', 'p5');
  g.next();
  expect(g.dead).toEqual(['p3', 'p1', 'p4', 'p5']);
});

test('disease prevents one hunt and tough guy falls on the following dawn', () => {
  const g = setup('wolf', 'diseased', 'tough', 'villager', 'villager', 'villager');
  g.choose('p0', 'p1');
  g.next();
  g.next();
  g.next();
  g.next();
  expect(g.targets('p0')).toEqual([]);
  g.next();
  g.next();
  g.next();
  g.next();
  g.choose('p0', 'p2');
  g.next();
  expect(g.dead).toEqual(['p1']);
  g.next();
  g.next();
  g.next();
  g.next();
  expect(g.dead).toEqual(['p1', 'p2']);
});

test('idiot cannot abstain and automatically casts a legal vote', () => {
  const g = setup('wolf', 'idiot', 'villager', 'villager');
  g.phase = 'vote';
  expect(g.targets('p1')).not.toContain('abstain');
  g.next();
  expect(g.history[0].vote?.votes[0].id).toBe('p1');
});

test('the last wolf can select two distinct targets after a cub dies', () => {
  const g = setup('wolf', 'cub', 'villager', 'villager', 'villager', 'villager');
  g.phase = 'vote';
  g.choose('p2', 'p1');
  g.next();
  expect(g.doubleHunt('p0')).toBe(true);
  g.choose('p0', 'p2');
  g.choose('p0', 'p3');
  const restored = Game.restore(g.snapshot());
  restored.next();
  expect(restored.dead.sort()).toEqual(['p1', 'p2', 'p3']);
  expect(restored.history.at(-1)?.night?.fallen?.sort()).toEqual(['p2', 'p3']);
});

test('an opening-day hunter uses their ballot as a fallback mark', () => {
  const g = setup('wolf', 'hunter', 'villager', 'villager');
  g.phase = 'vote';
  g.choose('p1', 'p0');
  g.choose('p2', 'p1');
  g.choose('p3', 'p1');
  g.next();
  expect(g.winner).toBe('villagers');
  expect(g.history[0].vote?.shot).toBe('p0');
});
