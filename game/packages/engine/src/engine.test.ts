import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACTION_COUNTS, ACTIONS, COLORS, DECK_SIZE, NUMBERS, createDeck, createSeededRandom, eligibleResponders, findWinningPartition, hasWon, isValidSet, MAX_INTERRUPT_DURATION_MS, openInterrupt, respondToInterrupt, expireInterrupt, NORMAL_CARD_COUNT, TEAL_CARD_COUNT, type Card, type Color, type NumberValue, type Shape, type TableCard, type Set as TableSet } from './index';

function normalCard(id: string, color: Color, number: NumberValue, shape: Shape): Card {
  return { id, kind: 'normal', color, number, shape };
}

function independentWinCheck(cards: readonly Card[]): boolean {
  if (cards.length !== 9) return false;
  const table = cards as TableCard[];
  const patterns = ['color', 'number', 'shape'] as const;
  const pairs = (remaining: readonly TableCard[]) => {
    const result: Array<[TableCard, TableCard]> = [];
    for (let left = 0; left < remaining.length - 1; left += 1) {
      for (let right = left + 1; right < remaining.length; right += 1) result.push([remaining[left], remaining[right]]);
    }
    return result;
  };
  for (const [left, right] of pairs(table.slice(1))) {
    const set1 = [table[0], left, right] as TableSet;
    const ids1 = new Set(set1.map((card) => card.id));
    const remaining = table.filter((card) => !ids1.has(card.id));
    for (const [secondLeft, secondRight] of pairs(remaining.slice(1))) {
      const set2 = [remaining[0], secondLeft, secondRight] as TableSet;
      const ids2 = new Set(set2.map((card) => card.id));
      const set3 = remaining.filter((card) => !ids2.has(card.id)) as unknown as TableSet;
      const partition = [set1, set2, set3];
      for (const first of patterns) for (const second of patterns) for (const third of patterns) {
        if (new Set([first, second, third]).size === 3
          && isValidSet(partition[0], first)
          && isValidSet(partition[1], second)
          && isValidSet(partition[2], third)) return true;
      }
    }
  }
  return false;
}

describe('rules documentation totals', () => {
  it('keeps stated deck totals aligned with constants', () => {
    const rules = readFileSync(new URL('../../../../docs/rules.md', import.meta.url), 'utf8');
    expect(rules).toContain('388-card');
    expect(rules).toContain('| Normal | 315 |');
    expect(rules).toContain('STEAL 30, APPEAL 16, CONCEAL 14, REVEAL 10');
    expect(rules).toContain('388 − 6 × players');
  });
});

describe('seeded deck generation', () => {
  it('creates the exact 388-card deck with opaque, unique ids', () => {
    const deck = createDeck(createSeededRandom('test-seed'));
    expect(deck).toHaveLength(DECK_SIZE);
    expect(DECK_SIZE).toBe(388);
    expect(deck.filter((card) => card.kind === 'normal')).toHaveLength(NORMAL_CARD_COUNT);
    expect(NORMAL_CARD_COUNT).toBe(315);
    expect(deck.filter((card) => card.kind === 'teal')).toHaveLength(TEAL_CARD_COUNT);
    expect(TEAL_CARD_COUNT).toBe(3);
    for (const action of ACTIONS) {
      expect(deck.filter((card) => card.kind === 'action' && card.action === action)).toHaveLength(ACTION_COUNTS[action]);
    }
    expect(new Set(deck.map((card) => card.id)).size).toBe(DECK_SIZE);
    expect(deck.every((card) => /^[0-9a-f]{32}$/.test(card.id))).toBe(true);
    expect(new Set(deck.filter((card) => card.kind === 'normal').map((card) => `${card.color}/${card.number}/${card.shape}`)).size).toBe(315);
  });

  it('is reproducible for a seed while producing different games for different seeds', () => {
    expect(createDeck(createSeededRandom('same'))).toEqual(createDeck(createSeededRandom('same')));
    expect(createDeck(createSeededRandom('same'))).not.toEqual(createDeck(createSeededRandom('different')));
  });

  it('includes each of the five configured colors', () => {
    const deck = createDeck(createSeededRandom('colors'));
    expect(new Set(deck.filter((card) => card.kind === 'normal').map((card) => card.color))).toEqual(new Set(COLORS));
  });
});

describe('sets and win partitions', () => {
  it('allows TEAL to adopt a number or shape but only has its fixed Teal color', () => {
    const matchingNumber = [
      normalCard('a', 'rose', 4, 'circle'),
      normalCard('b', 'grape', 4, 'square'),
      { id: 'wild', kind: 'teal' } as const
    ];
    const matchingShape = [
      normalCard('c', 'periwinkle', 1, 'hexagon'),
      normalCard('d', 'frenchBlue', 7, 'hexagon'),
      { id: 'wild2', kind: 'teal' } as const
    ];
    const colorOnly = [
      normalCard('e', 'teal', 1, 'circle'),
      { id: 'wild3', kind: 'teal' } as const,
      { id: 'wild4', kind: 'teal' } as const
    ];
    expect(isValidSet(matchingNumber, 'number')).toBe(true);
    expect(isValidSet(matchingShape, 'shape')).toBe(true);
    expect(isValidSet(colorOnly, 'color')).toBe(true);
    expect(isValidSet([
      normalCard('f', 'periwinkle', 1, 'circle'),
      normalCard('g', 'rose', 2, 'triangle'),
      { id: 'wild5', kind: 'teal' }
    ], 'number')).toBe(false);
  });

  it('returns a partition into three valid sets when the cards win', () => {
    const cards = [
      normalCard('a', 'periwinkle', 1, 'circle'),
      normalCard('b', 'periwinkle', 2, 'triangle'),
      normalCard('c', 'periwinkle', 3, 'square'),
      normalCard('d', 'rose', 4, 'circle'),
      normalCard('e', 'grape', 4, 'triangle'),
      normalCard('f', 'frenchBlue', 4, 'pentagon'),
      normalCard('g', 'rose', 2, 'hexagon'),
      normalCard('h', 'grape', 7, 'hexagon'),
      { id: 'wild-a', kind: 'teal' } as const
    ];
    const partition = findWinningPartition(cards);
    expect(partition).not.toBeNull();
    expect(partition).toHaveLength(3);
    expect(partition?.every((set) =>
      isValidSet(set, 'color') || isValidSet(set, 'number') || isValidSet(set, 'shape')
    )).toBe(true);
    expect(new Set(partition?.flat().map((card) => card.id)).size).toBe(9);
    expect(hasWon(cards)).toBe(true);
  });

  it('matches an independent partition search across generated nine-card tables', () => {
    const colorArb = fc.constantFrom(...COLORS);
    const shapeArb = fc.constantFrom('circle', 'triangle', 'square', 'pentagon', 'hexagon', 'heart', 'star');
    const cardArb = fc.oneof(
      fc.record({
        kind: fc.constant<'normal'>('normal'),
        color: colorArb,
        number: fc.constantFrom(...NUMBERS),
        shape: shapeArb
      }),
      fc.constant({ kind: 'teal' as const })
    );
    fc.assert(fc.property(fc.array(cardArb, { minLength: 9, maxLength: 9 }), (cards) => {
      const identified = cards.map((card, index) => ({ ...card, id: `card-${index}` })) as Card[];
      expect(hasWon(identified)).toBe(independentWinCheck(identified));
    }), { numRuns: 250 });
  });

  it('returns deterministic, disjoint, complete and valid groups for every winning table', () => {
    const colorArb = fc.constantFrom(...COLORS);
    const shapeArb = fc.constantFrom('circle', 'triangle', 'square', 'pentagon', 'hexagon', 'heart', 'star');
    const cardArb = fc.oneof(
      fc.record({
        kind: fc.constant<'normal'>('normal'),
        color: colorArb,
        number: fc.constantFrom(...NUMBERS),
        shape: shapeArb
      }),
      fc.constant({ kind: 'teal' as const })
    );
    fc.assert(fc.property(fc.array(cardArb, { minLength: 9, maxLength: 9 }), (cards) => {
      const identified = cards.map((card, index) => ({ ...card, id: `card-${index}` })) as Card[];
      const partition = findWinningPartition(identified);
      expect(partition !== null).toBe(hasWon(identified));
      if (!partition) return;

      // Deterministic: identical input yields the identical grouping.
      expect(findWinningPartition(identified.map((card) => ({ ...card }))))
        .toEqual(partition.map((set) => set.map((card) => ({ ...card }))));

      expect(partition).toHaveLength(3);
      for (const set of partition) {
        expect(isValidSet(set, 'color') || isValidSet(set, 'number') || isValidSet(set, 'shape')).toBe(true);
      }
      const ids = partition.flat().map((card) => card.id);
      expect(new Set(ids).size).toBe(9);
      expect(new Set(ids)).toEqual(new Set(identified.map((card) => card.id)));
    }), { numRuns: 300 });
  });
});

describe('interrupt transitions', () => {
  const action = { id: 'interrupt-1', kind: 'STEAL' as const, actorId: 'a', targetId: 'b', targetCardId: 'slot-1' };
  const appeal = { id: 'appeal-1', kind: 'action' as const, action: 'APPEAL' as const };

  it('opens for at most 30 seconds and expires without an appeal', () => {
    const result = openInterrupt(action, [{ id: 'a', hand: [] }, { id: 'b', hand: [appeal] }], 1000);
    expect(result.status).toBe('open');
    if (result.status !== 'open') return;
    expect(result.interrupt.endsAt).toBe(1000 + MAX_INTERRUPT_DURATION_MS);
    const endsAt = result.interrupt.endsAt ?? 0;
    expect(expireInterrupt(result.interrupt, endsAt)).toEqual({ status: 'resolved', reason: 'expired' });
  });

  it('auto-resolves when no eligible player holds APPEAL', () => {
    expect(openInterrupt(action, [{ id: 'a', hand: [appeal] }, { id: 'b', hand: [] }], 0))
      .toEqual({ status: 'resolved', reason: 'no-appeal-available' });
  });

  it('only waits for the targeted player on STEAL and REVEAL', () => {
    const result = openInterrupt(action, [
      { id: 'a', hand: [appeal] },
      { id: 'b', hand: [appeal] },
      { id: 'c', hand: [appeal] }
    ], 0);
    expect(result.status).toBe('open');
    if (result.status === 'open') expect(result.interrupt.responderIds).toEqual(['b']);
  });

  it('allows any opponent to appeal CONCEAL and opens a counter-appeal link', () => {
    const conceal = { ...action, kind: 'CONCEAL' as const, targetId: 'a' };
    const result = openInterrupt(conceal, [
      { id: 'a', hand: [appeal] },
      { id: 'b', hand: [appeal] },
      { id: 'c', hand: [appeal] }
    ], 0);
    expect(result.status).toBe('open');
    if (result.status !== 'open') return;
    expect(result.interrupt.responderIds).toEqual(['b', 'c']);
    // b appeals (depth 1): opens a counter-appeal link for actor a
    const linked = respondToInterrupt(result.interrupt, 'b', 'appeal', 1, 'appeal-b');
    expect(linked.status).toBe('open');
    if (linked.status !== 'open') return;
    expect(linked.interrupt.appeals).toEqual([{ playerId: 'b', cardId: 'appeal-b' }]);
    expect(eligibleResponders(linked.interrupt)).toEqual(['a']);
    // a counter-appeals (depth 2)
    const counter = respondToInterrupt(linked.interrupt, 'a', 'appeal', 2, 'appeal-a');
    expect(counter.status).toBe('open');
    if (counter.status !== 'open') return;
    expect(counter.interrupt.appeals).toEqual([
      { playerId: 'b', cardId: 'appeal-b' },
      { playerId: 'a', cardId: 'appeal-a' }
    ]);
    expect(eligibleResponders(counter.interrupt)).toEqual(['b']);
    // b passes at depth 2 (even): chain ends, action resolves
    const ended = respondToInterrupt(counter.interrupt, 'b', 'pass', 3);
    expect(ended.status).toBe('resolved');
    expect(ended.reason).toBe('all-passed');
  });

  it('alternates the eligible responder for an indefinite number of links', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 8 }), (appeals) => {
      const opened = openInterrupt(action, [
        { id: 'a', hand: [appeal, { id: 'appeal-a2', kind: 'action', action: 'APPEAL' }] },
        { id: 'b', hand: [appeal, { id: 'appeal-b2', kind: 'action', action: 'APPEAL' }] }
      ], 0);
      expect(opened.status).toBe('open');
      if (opened.status !== 'open') return;
      let interrupt = opened.interrupt;
      let now = 0;
      for (let depth = 0; depth < appeals; depth += 1) {
        const expected = depth % 2 === 0 ? ['b'] : ['a'];
        expect(eligibleResponders(interrupt)).toEqual(expected);
        const playerId = expected[0];
        now += 1000;
        const response = respondToInterrupt(interrupt, playerId, 'appeal', now, `appeal-${depth}`);
        expect(response.status).toBe('open');
        if (response.status !== 'open') return;
        interrupt = response.interrupt;
        expect(interrupt.appeals).toHaveLength(depth + 1);
        // Each link gets its own fresh 30 second window.
        expect(interrupt.endsAt).toBe(now + MAX_INTERRUPT_DURATION_MS);
      }
      const terminalPlayer = appeals % 2 === 0 ? 'b' : 'a';
      expect(eligibleResponders(interrupt)).toEqual([terminalPlayer]);
      expect(respondToInterrupt(interrupt, terminalPlayer, 'pass', now + 1))
        .toEqual({ status: 'resolved', reason: 'all-passed' });
    }), { numRuns: 9 });
  });

  it('alternates a CONCEAL race between the first appealer and the actor', () => {
    const conceal = { ...action, kind: 'CONCEAL' as const, targetId: 'a' };
    const opened = openInterrupt(conceal, [
      { id: 'a', hand: [appeal] },
      { id: 'b', hand: [appeal] },
      { id: 'c', hand: [appeal] }
    ], 0);
    expect(opened.status).toBe('open');
    if (opened.status !== 'open') return;
    expect(eligibleResponders(opened.interrupt)).toEqual(['b', 'c']);

    // Either opponent may open the race; the first one is remembered.
    const first = respondToInterrupt(opened.interrupt, 'c', 'appeal', 1, 'appeal-c');
    if (first.status !== 'open') throw new Error('Expected an open link');
    expect(eligibleResponders(first.interrupt)).toEqual(['a']);
    expect(() => respondToInterrupt(first.interrupt, 'b', 'pass', 2)).toThrow();

    const counter = respondToInterrupt(first.interrupt, 'a', 'appeal', 2, 'appeal-a');
    if (counter.status !== 'open') throw new Error('Expected an open link');
    expect(eligibleResponders(counter.interrupt)).toEqual(['c']);

    const third = respondToInterrupt(counter.interrupt, 'c', 'appeal', 3, 'appeal-c2');
    if (third.status !== 'open') throw new Error('Expected an open link');
    expect(eligibleResponders(third.interrupt)).toEqual(['a']);

    const ended = respondToInterrupt(third.interrupt, 'a', 'pass', 4);
    expect(ended).toEqual({ status: 'resolved', reason: 'all-passed' });
  });

  it('closes after all APPEAL holders pass and rejects ineligible responses', () => {
    const result = openInterrupt({ ...action, kind: 'CONCEAL' }, [
      { id: 'a', hand: [] },
      { id: 'b', hand: [appeal] },
      { id: 'c', hand: [appeal] }
    ], 0);
    expect(result.status).toBe('open');
    if (result.status !== 'open') return;
    const firstPass = respondToInterrupt(result.interrupt, 'b', 'pass', 1);
    expect(firstPass.status).toBe('open');
    if (firstPass.status !== 'open') return;
    expect(() => respondToInterrupt(firstPass.interrupt, 'a', 'pass', 2)).toThrow();
    expect(respondToInterrupt(firstPass.interrupt, 'c', 'pass', 2))
      .toEqual({ status: 'resolved', reason: 'all-passed' });
  });
});
