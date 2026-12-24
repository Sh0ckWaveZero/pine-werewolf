import { test, expect } from 'bun:test';
import { Game, type Role } from '../src/shared/game';
import { ROLES, isWolf, roleCountsFor } from '../src/shared/roles';

function table(...roles: Role[]) {
  const g = new Game(roles.map((_, i) => 'seat' + i));
  roles.forEach((r, i) => (g.roles['seat' + i] = r));
  return g;
}
function finishDay(g: Game) {
  expect(g.phase).toBe('dawn');
  g.next();
  g.next();
  g.next();
}
test('cursed survives, gets a private notice and joins the pack on the next night', () => {
  const g = table('wolf', 'cursed', 'villager', 'villager', 'villager', 'villager');
  g.choose('seat0', 'seat1');
  g.next();
  expect(g.dead).toEqual([]);
  expect(g.roles.seat1).toBe('cursed');
  expect(g.powers.notices?.seat1).toHaveLength(1);
  const h = Game.restore(g.snapshot());
  finishDay(h);
  expect(h.roles.seat1).toBe('wolf');
  expect(h.targets('seat1')).not.toContain('seat0');
  expect(h.powers.notices?.seat1).toHaveLength(2);
});
test('Cupid pairs on night one, lover death chains and copy inherits the dead role', () => {
  const g = table('wolf', 'cupid', 'doppel', 'seer', 'villager', 'villager', 'villager');
  g.choose('seat1', 'seat3');
  g.choose('seat1', 'seat4');
  g.choose('seat2', 'seat3');
  g.choose('seat0', 'seat3');
  g.next();
  expect(g.dead).toEqual(['seat3', 'seat4']);
  expect(g.roles.seat2).toBe('seer');
  finishDay(g);
  expect(g.targets('seat1')).toEqual([]);
  expect(g.targets('seat2')).toContain('seat0');
});
test('hag blocks both directions even after a recall and clears next night', () => {
  const g = table('wolf', 'hag', 'mayor', 'villager', 'villager');
  g.choose('seat1', 'seat2');
  g.next();
  g.next();
  g.powers.recalled = true;
  g.next();
  expect(g.targets('seat2')).toEqual([]);
  expect(g.targets('seat3')).not.toContain('seat2');
  g.next();
  expect(g.powers.exiled).toBeUndefined();
});
test('the extra card is safe for Drunk, survives restore and is used on night three', () => {
  for (let n = 0; n < 100; n++) {
    const g = new Game(
      Array.from({ length: 8 }, (_, i) => 'seat' + i),
      { counts: { ...roleCountsFor(8), villager: 0, wolf: 1, drunk: 1, mason: 2, cupid: 1, doppel: 1 } },
    );
    const r = g.powers.reserve!;
    expect(ROLES.includes(r)).toBe(true);
    expect(['drunk', 'mason', 'cupid', 'doppel', 'ghost']).not.toContain(r);
    expect(Object.values(g.roles).some(isWolf)).toBe(true);
    const id = Object.keys(g.roles).find((a) => g.roles[a] === 'drunk')!;
    // Keep automatic ballots from eliminating the Drunk during this timing test.
    for (const player of Object.keys(g.roles)) if (g.roles[player] === 'idiot') g.roles[player] = 'villager';
    g.next();
    finishDay(g);
    expect(g.roles[id]).toBe('drunk');
    const h = Game.restore(g.snapshot());
    h.next();
    finishDay(h);
    expect(h.roles[id]).toBe(r);
    expect(h.powers.reserve).toBeUndefined();
  }
});
test('ghost starts dead and only sends approved signals once per day, four total', () => {
  const g = new Game(
    Array.from({ length: 8 }, (_, i) => 'seat' + i),
    { counts: { ...roleCountsFor(8), villager: 3, ghost: 1 }, openingDay: true },
  );
  const id = g.dead[0];
  expect(g.roles[id]).toBe('ghost');
  for (let day = 0; day < 5; day++) {
    g.signal(id, 'hello');
    g.signal(id, 'ใช่');
    g.signal(id, 'ไม่ใช่');
    expect(g.powers.signal).toBe(day < 4 ? 'ใช่' : undefined);
    g.next();
    expect(g.targets(id)).toEqual([]);
    g.next();
    g.next();
    g.next();
  }
  expect(g.powers.signals).toBe(4);
});
test('Mason trial waits for next night, excludes accused, requires majority, records defeat', () => {
  for (const second of [false, true]) {
    const g = table('wolf', 'mason', 'mason', 'mason', 'villager', 'villager');
    g.accuse('seat1');
    expect(g.juror('seat2')).toBe(false);
    g.next();
    finishDay(g);
    expect(g.juror('seat1')).toBe(false);
    expect(g.juror('seat2')).toBe(true);
    g.powers.jury = { seat2: true, seat3: second };
    g.next();
    expect(g.dead.includes('seat1')).toBe(second);
    expect(g.powers.lost ?? []).toEqual(second ? ['seat1'] : []);
  }
});
test('vampire ignores wolves and protection, bite resolves after the runoff', () => {
  const g = table('wolf', 'vampire', 'doctor', 'villager', 'villager', 'villager');
  g.choose('seat0', 'seat1');
  g.choose('seat1', 'seat3');
  g.choose('seat2', 'seat3');
  g.next();
  expect(g.dead).toEqual([]);
  g.next();
  g.next();
  g.choose('seat4', 'seat0');
  g.choose('seat5', 'seat1');
  g.next();
  expect(g.dead).toEqual([]);
  g.next();
  expect(g.dead).toEqual(['seat3']);
});
test('cult cannot recruit predators, recruitment announced at dawn', () => {
  const g = table('wolf', 'vampire', 'cult', 'villager', 'villager', 'villager');
  for (const target of ['seat0', 'seat1', 'seat3']) {
    g.powers.cult = ['seat2'];
    g.choose('seat2', target);
    g.next();
    expect(g.powers.cult.includes(target)).toBe(target === 'seat3');
    finishDay(g);
  }
  expect(g.powers.notices?.seat3).toHaveLength(1);
});
test('end checks resolve Tanner, mixed lovers, cult, vampires and wolves in order', () => {
  const t = table('wolf', 'vampire', 'tanner', 'villager');
  t.phase = 'vote';
  t.powers.bitten = ['seat3'];
  t.powers.lovers = ['seat0', 'seat1'];
  t.choose('seat0', 'seat2');
  t.next();
  expect(t.winner).toBe('tanner');
  for (const love of [true, false]) {
    const g = table('wolf', 'vampire', 'villager', 'villager');
    g.dead = ['seat2', 'seat3'];
    if (love) g.powers.lovers = ['seat0', 'seat1'];
    g.next();
    expect(g.winner).toBe(love ? 'lovers' : 'vampires');
  }
  const c = table('cult', 'villager', 'villager', 'villager');
  c.powers.cult = ['seat0', 'seat1', 'seat2'];
  c.choose('seat0', 'seat3');
  c.next();
  expect(c.winner).toBe('cult');
});
