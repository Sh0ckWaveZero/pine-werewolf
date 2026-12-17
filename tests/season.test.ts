import { describe, expect, it } from 'bun:test';
import { seasonForDate } from '../src/client/season-date';

const at = (month: number, day: number) => seasonForDate(new Date(2026, month - 1, day));

describe('seasonForDate', () => {
  it('is festive from mid December to early January', () => {
    expect(at(12, 15)).toBe('christmas');
    expect(at(12, 31)).toBe('christmas');
    expect(at(1, 5)).toBe('christmas');
  });

  it('snows from January to mid February', () => {
    expect(at(1, 6)).toBe('snow');
    expect(at(2, 15)).toBe('snow');
  });

  it('uses fireflies from late February to April', () => {
    expect(at(2, 16)).toBe('fireflies');
    expect(at(4, 30)).toBe('fireflies');
  });

  it('rains from May to October', () => {
    expect(at(5, 1)).toBe('rain');
    expect(at(10, 31)).toBe('rain');
  });

  it('drops leaves in November and early December', () => {
    expect(at(11, 1)).toBe('autumn');
    expect(at(12, 14)).toBe('autumn');
  });
});
