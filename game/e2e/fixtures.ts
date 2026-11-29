import { expect, type Page } from '@playwright/test';
import type { Card } from '@3eal/engine';
import type { PublicSlot, ServerMsg, View } from '../src/shared/protocol';

export const ALICE = '00000000-0000-4000-8000-000000000001';
export const BOB = '00000000-0000-4000-8000-000000000002';
export const VIEWER = '00000000-0000-4000-8000-000000000003';

export function normalCard(id: string, number: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 1): Card {
  return {
    id,
    kind: 'normal',
    color: number % 2 === 0 ? 'rose' : 'periwinkle',
    number,
    shape: number % 2 === 0 ? 'triangle' : 'circle'
  };
}

export const aliceCards: Card[] = [normalCard('alice-1', 1), normalCard('alice-2', 2), normalCard('alice-3', 3)];
export const bobCards: Card[] = [normalCard('bob-1', 1), normalCard('bob-2', 2), normalCard('bob-3', 3)];

export interface InterruptFixture {
  id: string;
  kind: 'CONCEAL' | 'STEAL' | 'REVEAL';
  actorId: string;
  targetId: string;
  targetCardId: string;
  endsAt: number | null;
  /** Number of appeals already played (0 = first link). */
  appealDepth?: number;
  /** Players who have already played an APPEAL, oldest first. */
  appealPlayers?: string[];
}

export interface ViewOptions {
  phase?: 'lobby' | 'playing' | 'finished';
  hostId?: string;
  activePlayerId?: string | null;
  paused?: boolean;
  pauseRemaining?: { turn: number | null; interrupt: number | null } | null;
  interrupt?: InterruptFixture | null;
  aliceTable?: PublicSlot[];
  bobTable?: PublicSlot[];
  aliceHand?: Card[];
  winnerId?: string | null;
  winningSets?: string[][] | null;
  reveal?: boolean;
  turnNumber?: number;
  turnDurationSeconds?: number;
  rejoinRequests?: Array<{ requestId: string; name: string }>;
  lastInterruptResult?: {
    kind: 'CONCEAL' | 'STEAL' | 'REVEAL';
    outcome: 'appealed' | 'resolved' | 'expired';
    resolvedAt: number;
    appealDepth?: number;
    appealedBy?: string | null;
  } | null;
  awayIds?: string[];
  spectators?: Array<{ id: string; name: string; connected: boolean }>;
  extraPlayers?: number;
  interruptCard?: { cardId: string; card: Card; revealed: boolean } | null;
  stolenToHandAt?: number | null;
  actionRefillCount?: number;
  viewerId?: string;
}

function concealed(cards: Card[]): PublicSlot[] {
  return cards.map((card) => ({ state: 'concealed', cardId: card.id }));
}

export function playerView(options: ViewOptions = {}): View {
  const phase = options.phase ?? 'playing';
  const aliceTable = options.aliceTable ?? concealed(aliceCards);
  const bobTable = options.bobTable ?? concealed(bobCards);
  const activePlayerId = options.activePlayerId === undefined ? BOB : options.activePlayerId;
  const reveal = options.reveal ?? phase === 'finished';
  const extras = Array.from({ length: options.extraPlayers ?? 0 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(100 + index).padStart(12, '0')}`,
    name: `Extra ${index + 1}`,
    connected: true,
    away: false,
    table: []
  }));

  const viewerId = options.viewerId ?? ALICE;
  const data: Record<string, unknown> = {
    roomCode: 'ABCD',
    rulesVersion: 2,
    rulesMigrationNotice: false,
    phase,
    hostId: options.hostId ?? ALICE,
    players: [
      { id: ALICE, name: 'Alice', connected: !options.awayIds?.includes(ALICE), away: options.awayIds?.includes(ALICE) ?? false, table: aliceTable },
      { id: BOB, name: 'Bob', connected: !options.awayIds?.includes(BOB), away: options.awayIds?.includes(BOB) ?? false, table: bobTable },
      ...extras
    ],
    spectators: options.spectators ?? [],
    spectatorCount: options.spectators?.length ?? 0,
    activePlayerId,
    turnEndsAt: phase === 'playing' && !options.paused ? Date.now() + 60_000 : null,
    turnRemainingMs: null,
    turnDurationSeconds: options.turnDurationSeconds ?? 60,
    turnNumber: options.turnNumber ?? 1,
    paused: options.paused ?? false,
    pauseRemaining: options.pauseRemaining ?? null,
    interrupt: options.interrupt
      ? { appealDepth: 0, appealPlayers: [], ...options.interrupt }
      : null,
    lastInterruptResult: options.lastInterruptResult
      ? { appealDepth: 0, appealedBy: null, ...options.lastInterruptResult }
      : null,
    deckCount: 200,
    winnerId: options.winnerId === undefined ? (phase === 'finished' ? ALICE : null) : options.winnerId,
    winningSets: options.winningSets ?? null,
    you: {
      id: viewerId,
      hand: options.aliceHand ?? [],
      concealedOwn: Object.fromEntries(aliceCards.map((card) => [card.id, card])),
      interruptCard: options.interruptCard ?? null,
      stolenToHandAt: options.stolenToHandAt ?? null,
      actionRefillCount: options.actionRefillCount ?? 0,
      rejoinRequests: viewerId === (options.hostId ?? ALICE) ? options.rejoinRequests ?? [] : []
    }
  };

  if (reveal) {
    data['reveal'] = {
      players: {
        [ALICE]: { table: aliceCards, hand: [] },
        [BOB]: { table: bobCards, hand: [] }
      },
      deck: []
    };
  }

  return { role: 'player', data } as unknown as View;
}

/** A spectator view: public information plus only the spectator's own ID. */
export function spectatorView(options: ViewOptions = {}): View {
  const view = playerView(options);
  if (view.role !== 'player') throw new Error('Expected a player view');
  const { you, ...publicData } = view.data;
  return {
    role: 'spectator',
    data: { ...publicData, you: { id: you.id, interruptCard: null } }
  } as unknown as View;
}

export async function mockConfig(page: Page): Promise<void> {
  await page.route('**/api/config', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ turnstileSiteKey: '', webAnalyticsToken: '' })
  }));
}

type MockSocket = {
  send: (message: string) => void;
  close: (options?: { code?: number; reason?: string }) => Promise<void>;
};

/** Serves a mocked game socket, replying to every `join` with the given view. */
export async function mockRoomSocket(
  page: Page,
  roomCode: string,
  view: View | (() => View),
  sent: string[] = [],
  onJoin?: (webSocket: MockSocket) => void,
  onClientMessage?: (message: Record<string, unknown>, webSocket: MockSocket) => void
): Promise<void> {
  await page.routeWebSocket(new RegExp(`/api/rooms/${roomCode}/ws$`), (webSocket) => {
    webSocket.onMessage((message) => {
      if (typeof message !== 'string') return;
      sent.push(message);
      let parsed: unknown;
      try {
        parsed = JSON.parse(message);
      } catch {
        return;
      }
      if (typeof parsed !== 'object' || parsed === null) return;
      const parsedMessage = parsed as Record<string, unknown>;
      if (parsedMessage['t'] === 'join') {
        const response: ServerMsg = { t: 'view', view: typeof view === 'function' ? view() : view };
        webSocket.send(JSON.stringify(response));
        onJoin?.(webSocket);
        return;
      }
      onClientMessage?.(parsedMessage, webSocket);
    });
  });
}

/** Card IDs shown in the viewer's own Table, in slot order. */
export async function ownSlotIds(page: Page): Promise<string[]> {
  return page.getByTestId('own-table-panel')
    .locator(`[data-table-owner="${ALICE}"]`)
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset['cardId'] ?? ''));
}

export async function waitForOwnTable(page: Page, name: RegExp | string): Promise<void> {
  await expect(page.getByRole('heading', { name })).toBeVisible();
}
