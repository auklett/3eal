import { ACTIONS, COLORS, NUMBERS, SHAPES, type Card, type RandomSource } from './types';
import { randomId, shuffle } from './random';

export const NORMAL_COLORS = 5;
export const NORMAL_NUMBERS = 9;
export const NORMAL_SHAPES = 7;
export const NORMAL_CARD_COUNT = NORMAL_COLORS * NORMAL_NUMBERS * NORMAL_SHAPES;
export const TEAL_CARD_COUNT = 3;
export const ACTION_COUNTS = {
  STEAL: 30,
  APPEAL: 16,
  CONCEAL: 14,
  REVEAL: 10
} as const;
export const ACTION_CARD_COUNT = Object.values(ACTION_COUNTS).reduce((total, count) => total + count, 0);
export const DECK_SIZE = NORMAL_CARD_COUNT + TEAL_CARD_COUNT + ACTION_CARD_COUNT;
export const MAX_STARTING_PLAYERS = 10;

export function createDeck(random: RandomSource): Card[] {
  const cards: Card[] = [];

  for (const color of COLORS) {
    for (const number of NUMBERS) {
      for (const shape of SHAPES) {
        cards.push({ id: randomId(random), kind: 'normal', color, number, shape });
      }
    }
  }

  for (let copy = 0; copy < TEAL_CARD_COUNT; copy += 1) {
    cards.push({ id: randomId(random), kind: 'teal' });
  }

  for (const action of ACTIONS) {
    for (let copy = 0; copy < ACTION_COUNTS[action]; copy += 1) {
      cards.push({ id: randomId(random), kind: 'action', action });
    }
  }

  return shuffle(cards, random);
}
