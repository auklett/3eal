import type { Card, Set, TableCard } from './types';

export type SetPattern = 'color' | 'number' | 'shape';

export function isValidSet(cards: readonly Card[], pattern: SetPattern = 'color'): cards is Set {
  if (cards.length !== 3 || cards.some((card) => card.kind === 'action')) return false;
  const tableCards = cards as TableCard[];

  if (pattern === 'color') {
    const colors = tableCards.map((card) => card.kind === 'teal' ? 'teal' : card.color === 'teal' ? 'teal' : card.color);
    return colors.every((color) => color === colors[0]);
  }
  if (pattern === 'number') {
    const numbered = tableCards.filter((card) => card.kind === 'normal');
    if (numbered.length === 0) return true;
    return numbered.every((card) => card.number === numbered[0].number);
  }
  const shaped = tableCards.filter((card) => card.kind === 'normal');
  if (shaped.length === 0) return true;
  return shaped.every((card) => card.shape === shaped[0].shape);
}

function choosePairs<T>(values: readonly T[]): Array<[T, T]> {
  const pairs: Array<[T, T]> = [];
  for (let first = 0; first < values.length - 1; first += 1) {
    for (let second = first + 1; second < values.length; second += 1) {
      pairs.push([values[first], values[second]]);
    }
  }
  return pairs;
}

/** Searches the 280 unique three-set partitions possible for a nine-card table. */
export function findWinningPartition(cards: readonly Card[]): Set[] | null {
  if (cards.length !== 9 || cards.some((card) => card.kind === 'action')) return null;
  const tableCards = cards as TableCard[];
  const assignments: SetPattern[][] = [
    ['color', 'number', 'shape'],
    ['color', 'shape', 'number'],
    ['number', 'color', 'shape'],
    ['number', 'shape', 'color'],
    ['shape', 'color', 'number'],
    ['shape', 'number', 'color']
  ];
  for (const [left, right] of choosePairs(tableCards.slice(1))) {
    const set1 = [tableCards[0], left, right] as Set;
    const set1Ids = new Set(set1.map((card) => card.id));
    const remaining = tableCards.filter((card) => !set1Ids.has(card.id));
    for (const [secondLeft, secondRight] of choosePairs(remaining.slice(1))) {
      const set2 = [remaining[0], secondLeft, secondRight] as Set;
      const set2Ids = new Set(set2.map((card) => card.id));
      const set3 = remaining.filter((card) => !set2Ids.has(card.id)) as unknown as Set;
      const partition = [set1, set2, set3];
      for (const assignment of assignments) {
        if (partition.every((set, index) => isValidSet(set, assignment[index]))) return partition;
      }
    }
  }
  return null;
}

export function hasWon(cards: readonly Card[]): boolean {
  return findWinningPartition(cards) !== null;
}

export function countCompleteSets(cards: readonly Card[]): number {
  if (cards.some((card) => card.kind === 'action')) return 0;

  const count = (remaining: TableCard[]): number => {
    if (remaining.length < 3) return 0;
    const [first, ...rest] = remaining;
    let best = count(rest);
    for (const [left, right] of choosePairs(rest)) {
      const candidate = [first, left, right];
      if (!isValidSet(candidate, 'color')
        && !isValidSet(candidate, 'number')
        && !isValidSet(candidate, 'shape')) continue;
      const used = new Set(candidate.map((card) => card.id));
      best = Math.max(best, 1 + count(remaining.filter((card) => !used.has(card.id))));
    }
    return best;
  };

  return count(cards as TableCard[]);
}
