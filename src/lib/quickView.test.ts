import { describe, expect, it } from 'vitest';
import { customizeOrder, moveQuickCard, parseQuickView, QUICK_DEFAULT, toggleQuickCard } from './quickView';

describe('quick view', () => {
  it('starts with the ring and the room', () => {
    expect(parseQuickView(null)).toEqual(QUICK_DEFAULT);
    expect(parseQuickView('not json')).toEqual(QUICK_DEFAULT);
    expect(parseQuickView('{"a":1}')).toEqual(QUICK_DEFAULT);
  });
  it('keeps known cards once each, at most three', () => {
    expect(parseQuickView('["week","old","week","goal","ring","room"]')).toEqual(['week', 'goal', 'ring']);
    expect(parseQuickView('[]')).toEqual([]);
  });
  it('turns cards on and off, never a fourth', () => {
    expect(toggleQuickCard(['ring'], 'week')).toEqual(['ring', 'week']);
    expect(toggleQuickCard(['ring', 'week'], 'ring')).toEqual(['week']);
    const full = ['ring', 'room', 'week'] as const;
    expect(toggleQuickCard([...full], 'goal')).toEqual([...full]);
  });
  it('moves a card to another card\'s place', () => {
    expect(moveQuickCard(['ring', 'room', 'week'], 'week', 'ring')).toEqual(['week', 'ring', 'room']);
    expect(moveQuickCard(['ring', 'room', 'week'], 'ring', 'week')).toEqual(['room', 'week', 'ring']);
    expect(moveQuickCard(['ring', 'room'], 'goal', 'ring')).toEqual(['ring', 'room']);
  });
  it('lists the shown cards first in Customize', () => {
    expect(customizeOrder(['week', 'ring'])).toEqual(['week', 'ring', 'room', 'backlog', 'tomorrow', 'goal']);
  });
});
