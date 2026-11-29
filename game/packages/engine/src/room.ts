import { createDeck, MAX_STARTING_PLAYERS } from './deck';
import { expireInterrupt, openInterrupt, respondToInterrupt } from './interrupts';
import { createSeededRandom, shuffle } from './random';
import { findWinningPartition } from './sets';
import { ACTIONS } from './types';
import type {
  ActionCard,
  Card,
  CardId,
  InterruptAction,
  InterruptActionIntent,
  InterruptOutcome,
  InterruptState,
  TableCard
} from './types';
import { eligibleResponders } from './types';

export const DEFAULT_TURN_SECONDS = 60;
export const MIN_TURN_SECONDS = 15;
export const MAX_TURN_SECONDS = 180;
export const AWAY_AFTER_MS = 60_000;
export const REJOIN_REQUEST_TIMEOUT_MS = 60_000;
export const STARTING_ACTION_COUNT = ACTIONS.length;

export type TableSlot = { card: TableCard; revealed: boolean };
export type RoomPlayer = {
  id: string;
  sessionIds: string[];
  name: string;
  connected: boolean;
  away: boolean;
  awayAt: number | null;
  kicked: boolean;
  /** Present after the member chose Leave Lobby; purged on the next lobby reset. */
  left: boolean;
  table: TableSlot[];
  hand: Card[];
};
export type RoomSpectator = {
  id: string;
  sessionIds: string[];
  name: string;
  connected: boolean;
  /** Present after the member chose Leave Lobby; purged on the next lobby reset. */
  left: boolean;
};
export type RejoinRequest = {
  id: string;
  requesterId: string;
  spectatorId: string;
  playerId: string;
  name: string;
  expiresAt: number;
};
export type LastInterruptResult = {
  kind: InterruptAction;
  outcome: 'appealed' | 'resolved' | 'expired';
  /** Server timestamp of the resolution; clients key the transient notice on it. */
  resolvedAt: number;
  /** Number of appeals in the chain (0 = none). Odd => cancelled, even => resolved. */
  appealDepth: number;
  /** The decisive / last appealer, or null when the action resolved or expired. */
  appealedBy: string | null;
  /** Private: the STEAL actor when the stolen card went to their Hand. */
  stolenToHandBy?: string | null;
};

/**
 * Frozen countdowns captured while the host has the game paused. Absolute
 * deadlines are cleared on pause so nothing can expire; resume recomputes each
 * deadline as `now + remaining`.
 */
export type PauseRemaining = {
  turn: number | null;
  interrupt: number | null;
  away: Record<string, number>;
  rejoin: Record<string, number>;
};

export type RoomState = {
  roomCode: string;
  rulesVersion: number;
  rulesMigrationNotice: boolean;
  phase: 'lobby' | 'playing' | 'finished';
  hostId: string;
  players: RoomPlayer[];
  spectators: RoomSpectator[];
  turnDurationSeconds: number;
  deck: Card[];
  activePlayerId: string | null;
  turnNumber: number;
  turnEndsAt: number | null;
  turnRemainingMs: number | null;
  pendingAction: { actionCard: ActionCard; interrupt: InterruptState; appealCards: Card[] } | null;
  lastInterruptResult: LastInterruptResult | null;
  winnerId: string | null;
  /** Card IDs for the three validated sets found at the winning turn, grouped 3×3. */
  winningSets: string[][] | null;
  paused: boolean;
  pauseRemaining: PauseRemaining | null;
  randomSeed: string;
  randomCounter: number;
  rejoinRequests: RejoinRequest[];
  skipAfterInterrupt: boolean;
  turnRefillCount: number;
};

export type RoomIntent =
  | { t: 'setRole'; role: 'player' | 'spectator' }
  | { t: 'setTurnTimer'; seconds: number }
  | { t: 'pause' }
  | { t: 'resume' }
  | { t: 'start' }
  | { t: 'place'; cardId: string; slot: number }
  | { t: 'toHand'; slot: number }
  | { t: 'action'; cardId: string; kind: InterruptAction; targetId: string; slot: number }
  | { t: 'appeal'; cardId: string }
  | { t: 'pass' }
  | { t: 'endTurn' };

export type ReduceResult = { state: RoomState } | { state: RoomState; error: string };
export type DeadlineResult = { state: RoomState; expiredRejoinIds: string[] };
export type LeaveRoomResult = {
  result: ReduceResult;
  /** The participant removed (or marked as left) by this intent. */
  removedId?: string;
  /** True when no members remain, so the Worker must delete the room. */
  roomDeleted?: boolean;
};

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function cleanName(name: string): string {
  return name.trim();
}

function identityInUse(state: RoomState, id: string): boolean {
  return [...state.players, ...state.spectators].some((participant) =>
    participant.id === id || participant.sessionIds.includes(id)
  );
}

function findNextPlayerName(state: RoomState): string {
  const existingNames = [...state.players, ...state.spectators]
    .map(p => p.name.trim())
    .filter(name => /^Player (\d+)$/.test(name))
    .map(name => {
      const match = name.match(/^Player (\d+)$/);
      return match ? parseInt(match[1], 10) : null;
    })
    .filter((num): num is number => num !== null && num > 0);

  let nextNum = 1;
  while (existingNames.includes(nextNum)) {
    nextNum++;
  }
  return `Player ${nextNum}`;
}

function uniqueSpectatorName(state: RoomState, name: string): string {
  const existing = [...state.players, ...state.spectators].map((participant) => normalizeName(participant.name));
  const base = `${cleanName(name)} (spectator)`;
  if (!existing.includes(normalizeName(base))) return base;
  let suffix = 2;
  while (existing.includes(normalizeName(`${base} ${suffix}`))) suffix += 1;
  return `${base} ${suffix}`;
}

function randomFor(state: RoomState) {
  state.randomCounter += 1;
  return createSeededRandom(`${state.randomSeed}:${state.randomCounter}`);
}

function getPlayer(state: RoomState, playerId: string): RoomPlayer | undefined {
  return state.players.find((player) => player.id === playerId);
}

function getParticipant(state: RoomState, id: string): RoomPlayer | RoomSpectator | undefined {
  const player = getPlayer(state, id);
  if (player && !player.left) return player;
  const spectator = state.spectators.find((candidate) => candidate.id === id);
  return spectator && !spectator.left ? spectator : undefined;
}

/**
 * Host succession: the first remaining connected member in list order, with
 * players considered before spectators. Members who left or were kicked never
 * inherit. Used by both disconnect transfer and explicit leavings.
 */
function transferHost(state: RoomState): void {
  const members: Array<RoomPlayer | RoomSpectator> = [...state.players, ...state.spectators];
  const successor = members.find((member) => {
    if (member.id === state.hostId) return false;
    if (!member.connected || member.left) return false;
    return !('kicked' in member && member.kicked);
  });
  if (successor) state.hostId = successor.id;
}

function setPublicResult(
  state: RoomState,
  kind: InterruptAction,
  outcome: LastInterruptResult['outcome'],
  now: number,
  appealDepth = 0,
  appealedBy: string | null = null
): void {
  state.lastInterruptResult = { kind, outcome, resolvedAt: now, appealDepth, appealedBy };
}

/** Discarded cards are shuffled straight back into the draw deck. */
function discardToDeck(state: RoomState, cards: readonly Card[]): void {
  if (cards.length === 0) return;
  state.deck = shuffle([...state.deck, ...cards], randomFor(state));
}

function drawForTurn(state: RoomState): void {
  const card = state.deck.pop();
  const active = state.activePlayerId ? getPlayer(state, state.activePlayerId) : undefined;
  if (card && active) active.hand.push(card);
}

function beginTurn(state: RoomState, playerId: string, now: number): void {
  state.activePlayerId = playerId;
  state.turnNumber += 1;
  state.turnRemainingMs = null;
  state.turnEndsAt = now + state.turnDurationSeconds * 1000;
  // A result notice belongs to the turn it resolved in; never carry it forward.
  state.lastInterruptResult = null;
  state.turnRefillCount = 0;
  drawForTurn(state);
}

function nextTurn(state: RoomState, now: number): void {
  const currentIndex = state.players.findIndex((player) => player.id === state.activePlayerId);
  for (let offset = 1; offset <= state.players.length; offset += 1) {
    const candidate = state.players[(currentIndex + offset + state.players.length) % state.players.length];
    if (candidate?.connected && !candidate.away && !candidate.kicked) {
      beginTurn(state, candidate.id, now);
      return;
    }
  }
  state.activePlayerId = null;
  state.turnEndsAt = null;
  state.turnRemainingMs = null;
}

function finishTurn(state: RoomState, now: number): void {
  const active = state.activePlayerId ? getPlayer(state, state.activePlayerId) : undefined;
  if (!active) {
    state.turnEndsAt = null;
    return;
  }

  // The interrupt result was shown during this turn; a turn transition hides it.
  state.lastInterruptResult = null;
  const keptActionCards = active.hand.filter((card) => card.kind === 'action');
  discardToDeck(state, active.hand.filter((card) => card.kind !== 'action'));
  active.hand = keptActionCards;

  const winningPartition = active.table.length === 9
    ? findWinningPartition(active.table.map((slot) => slot.card))
    : null;
  if (winningPartition) {
    state.phase = 'finished';
    state.winnerId = active.id;
    state.winningSets = winningPartition.map((set) => set.map((card) => card.id));
    state.turnEndsAt = null;
    state.turnRemainingMs = null;
    state.pendingAction = null;
    state.skipAfterInterrupt = false;
    return;
  }

  state.turnEndsAt = null;
  state.turnRemainingMs = null;
  nextTurn(state, now);
}

function resolvePendingAction(
  state: RoomState,
  outcome: LastInterruptResult['outcome'],
  now: number,
  appealedBy: string | null = null
): void {
  const pending = state.pendingAction;
  if (!pending) return;
  const action = pending.interrupt;
  const appealDepth = action.appeals.length;
  const remaining = state.turnRemainingMs ?? 0;
  const actor = getPlayer(state, action.actorId);
  const target = getPlayer(state, action.targetId);
  let stolenToHand = false;
  const chainCards = [pending.actionCard, ...pending.appealCards];
  if (outcome === 'appealed') {
    discardToDeck(state, chainCards);
  } else {
    const targetSlotIndex = target?.table.findIndex((slot) => slot.card.id === action.targetCardId) ?? -1;
    const targetSlot = target?.table[targetSlotIndex];
    if (!actor || !target || !targetSlot) throw new Error('Pending action target no longer exists');

    if (action.kind === 'CONCEAL') {
      targetSlot.revealed = false;
    } else if (action.kind === 'REVEAL') {
      targetSlot.revealed = true;
    } else {
      target.table.splice(targetSlotIndex, 1);
      if (actor.table.length >= 9) {
        actor.hand.push(targetSlot.card);
        stolenToHand = true;
      } else {
        targetSlot.revealed = true;
        actor.table.push(targetSlot);
      }
    }
    discardToDeck(state, chainCards);
  }

  setPublicResult(state, action.kind, outcome, now, appealDepth, appealedBy);
  if (stolenToHand && state.lastInterruptResult) {
    state.lastInterruptResult.stolenToHandBy = action.actorId;
  }
  state.pendingAction = null;
  state.turnEndsAt = null;

  if (state.skipAfterInterrupt || (state.activePlayerId && getPlayer(state, state.activePlayerId)?.away)) {
    state.turnRemainingMs = null;
    state.skipAfterInterrupt = false;
    finishTurn(state, now);
    return;
  }

  state.turnRemainingMs = null;
  state.turnEndsAt = now + remaining;
}

function continueAfterInterrupt(state: RoomState, outcome: InterruptOutcome, now: number): void {
  if (outcome.status === 'open') {
    state.pendingAction = { ...state.pendingAction!, interrupt: outcome.interrupt };
    return;
  }
  finishInterruptChain(state, outcome.reason, now, outcome.appealedBy ?? null);
}

/**
 * Resolves a finished interrupt chain. Parity of the appeals played decides the
 * outcome: odd => cancelled ('appealed'), even (including zero) => resolved.
 * Expiry with zero appeals => 'expired'.
 */
function finishInterruptChain(
  state: RoomState,
  reason: 'appealed' | 'all-passed' | 'expired' | 'no-appeal-available',
  now: number,
  appealedBy: string | null = null
): void {
  const pending = state.pendingAction;
  if (!pending) return;
  const appeals = pending.interrupt.appeals;
  const depth = appeals.length;
  let outcome: LastInterruptResult['outcome'];
  let decidedBy: string | null = appealedBy;
  if (reason === 'appealed') {
    outcome = 'appealed';
    decidedBy = appeals[depth - 1]?.playerId ?? null;
  } else if (reason === 'no-appeal-available') {
    outcome = 'resolved';
  } else if (reason === 'all-passed') {
    if (depth % 2 === 1) {
      outcome = 'appealed';
      decidedBy = appeals[depth - 1]?.playerId ?? null;
    } else {
      outcome = 'resolved';
    }
  } else {
    if (depth === 0) {
      outcome = 'expired';
    } else if (depth % 2 === 1) {
      outcome = 'appealed';
      decidedBy = appeals[depth - 1]?.playerId ?? null;
    } else {
      outcome = 'resolved';
    }
  }
  resolvePendingAction(state, outcome, now, decidedBy);
}

function validTimer(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= MIN_TURN_SECONDS && seconds <= MAX_TURN_SECONDS;
}

export function createRoom(roomCode: string, hostId: string, hostSessionId: string, hostName: string, randomSeed: string): RoomState {
  const name = cleanName(hostName);
  if (!name || name.length > 24) throw new RangeError('Player name must contain 1 to 24 characters');
  if (hostId === hostSessionId) throw new RangeError('Public participant IDs and private session IDs must be different');
  return {
    roomCode,
    rulesVersion: 2,
    rulesMigrationNotice: false,
    phase: 'lobby',
    hostId,
    players: [{
      id: hostId,
      sessionIds: [hostSessionId],
      name,
      connected: true,
      away: false,
      awayAt: null,
      kicked: false,
      left: false,
      table: [],
      hand: []
    }],
    spectators: [],
    turnDurationSeconds: DEFAULT_TURN_SECONDS,
    deck: [],
    activePlayerId: null,
    turnNumber: 0,
    turnEndsAt: null,
    turnRemainingMs: null,
    pendingAction: null,
    lastInterruptResult: null,
    winnerId: null,
    winningSets: null,
    paused: false,
    pauseRemaining: null,
    randomSeed,
    randomCounter: 0,
    rejoinRequests: [],
    skipAfterInterrupt: false,
    turnRefillCount: 0
  };
}

export function addParticipant(
  state: RoomState,
  id: string,
  name: string,
  requestedRole: 'player' | 'spectator',
  sessionId: string
): ReduceResult {
  const normalized = normalizeName(name);
  if (!normalized || normalized.length > 24) return { state, error: 'Name must contain 1 to 24 characters' };
  if (identityInUse(state, id) || identityInUse(state, sessionId)) {
    return { state, error: 'Session is already a room participant' };
  }
  if (id === sessionId) return { state, error: 'Public participant and private session IDs must be different' };

  const existingNames = [...state.players, ...state.spectators].map((participant) => normalizeName(participant.name));
  if (existingNames.includes(normalized)) {
    // If the requested name is the default "Player 1" (case-insensitive), find the next available Player N
    if (normalized === 'player 1') {
      const finalName = findNextPlayerName(state);
      const next = structuredClone(state);
      const role = next.phase === 'lobby' ? requestedRole : 'spectator';
      if (role === 'player') {
        next.players.push({
          id,
          sessionIds: [sessionId],
          name: finalName,
          connected: true,
          away: false,
          awayAt: null,
          kicked: false,
          left: false,
          table: [],
          hand: []
        });
      } else {
        next.spectators.push({ id, sessionIds: [sessionId], name: cleanName(finalName), connected: true, left: false });
      }
      return { state: next };
    }
    // For custom names that are taken, return the existing error
    return { state, error: 'That name is already in use' };
  }

  const next = structuredClone(state);
  const role = next.phase === 'lobby' ? requestedRole : 'spectator';
  if (role === 'player') {
    next.players.push({
      id,
      sessionIds: [sessionId],
      name: cleanName(name),
      connected: true,
      away: false,
      awayAt: null,
      kicked: false,
      left: false,
      table: [],
      hand: []
    });
  } else {
    next.spectators.push({ id, sessionIds: [sessionId], name: cleanName(name), connected: true, left: false });
  }
  return { state: next };
}

export function requestRejoin(
  state: RoomState,
  requestId: string,
  requesterId: string,
  spectatorId: string,
  name: string,
  now: number
): ReduceResult {
  const normalized = normalizeName(name);
  const player = state.players.find((candidate) => normalizeName(candidate.name) === normalized && !candidate.kicked);
  if (!player) return { state, error: 'No player with that name can rejoin this room' };
  if (identityInUse(state, requesterId) || identityInUse(state, spectatorId) || requesterId === spectatorId) {
    return { state, error: 'Rejoin session is invalid' };
  }
  if (state.rejoinRequests.some((request) => request.requesterId === requesterId)) {
    return { state, error: 'A rejoin request is already pending for this session' };
  }
  const next = structuredClone(state);
  next.rejoinRequests.push({
    id: requestId,
    requesterId,
    spectatorId,
    playerId: player.id,
    name: player.name,
    expiresAt: now + REJOIN_REQUEST_TIMEOUT_MS
  });
  return { state: next };
}

export function resolveRejoinRequest(
  state: RoomState,
  actorId: string,
  requestId: string,
  accept: boolean,
  now: number
): { result: ReduceResult; acceptedPlayerId?: string; requesterId?: string; name?: string } {
  if (actorId !== state.hostId) return { result: { state, error: 'Only the host can decide rejoin requests' } };
  const request = state.rejoinRequests.find((item) => item.id === requestId);
  if (!request) return { result: { state, error: 'Rejoin request was not found or has expired' } };
  const next = structuredClone(state);
  const nextRequest = next.rejoinRequests.find((item) => item.id === requestId);
  if (!nextRequest) return { result: { state, error: 'Rejoin request was not found or has expired' } };
  next.rejoinRequests = next.rejoinRequests.filter((item) => item.id !== requestId);

  if (accept) {
    const player = getPlayer(next, request.playerId);
    if (!player || player.kicked) return { result: { state, error: 'That player can no longer rejoin' } };
    player.connected = true;
    player.sessionIds = [request.requesterId];
    player.away = false;
    player.awayAt = null;
    if (next.phase === 'playing' && next.activePlayerId === null && !next.paused) beginTurn(next, player.id, now);
    return {
      result: { state: next },
      acceptedPlayerId: player.id,
      requesterId: request.requesterId,
      name: request.name
    };
  }

  const spectatorName = uniqueSpectatorName(next, request.name);
  next.spectators.push({
    id: request.spectatorId,
    sessionIds: [request.requesterId],
    name: spectatorName,
    connected: true,
    left: false
  });
  return {
    result: { state: next },
    requesterId: request.requesterId,
    name: request.name
  };
}

function startGame(state: RoomState, now: number): string | undefined {
  if (state.phase !== 'lobby') return 'The game can only be started from the lobby';
  if (state.players.length < 2) return 'At least two players are required to start';
  if (state.players.length > MAX_STARTING_PLAYERS) {
    return `Up to ${MAX_STARTING_PLAYERS} players can start a game. Move extras to Spectator.`;
  }
  if (state.players.some((player) => player.kicked)) return 'Remove kicked seats before starting';

  const random = randomFor(state);
  const deck = createDeck(random);
  if (deck.filter((card) => card.kind !== 'action').length < state.players.length * 3) {
    return 'There are not enough Normal and TEAL cards to deal this many players';
  }

  // Take matching cards from the already-shuffled deck in fixed seat order.
  const take = (predicate: (card: Card) => boolean): Card | undefined => {
    const index = deck.findIndex(predicate);
    if (index === -1) return undefined;
    return deck.splice(index, 1)[0];
  };

  for (const player of state.players) {
    player.table = [];
    player.hand = [];
    for (let copy = 0; copy < 2; copy += 1) {
      const steal = take((candidate) => candidate.kind === 'action' && candidate.action === 'STEAL');
      if (!steal) return 'The deck ran out while dealing the starting STEAL cards';
      player.hand.push(steal);
    }
    const conceal = take((candidate) => candidate.kind === 'action' && candidate.action === 'CONCEAL');
    if (!conceal) return 'The deck ran out while dealing the starting CONCEAL cards';
    player.hand.push(conceal);
    while (player.table.length < 3) {
      const card = take((candidate) => candidate.kind !== 'action');
      if (!card) return 'The deck ran out while dealing the starting Tables';
      if (card.kind === 'action') return 'The deck ran out while dealing the starting Tables';
      // Starting Table cards are dealt revealed: everyone can see them.
      player.table.push({ card, revealed: true });
    }
  }
  state.deck = deck;
  state.phase = 'playing';
  state.winnerId = null;
  state.winningSets = null;
  state.paused = false;
  state.pauseRemaining = null;
  state.turnNumber = 0;
  state.turnEndsAt = null;
  state.turnRemainingMs = null;
  state.pendingAction = null;
  state.lastInterruptResult = null;
  state.skipAfterInterrupt = false;

  const startingPlayer = state.players[Math.floor(randomFor(state)() * state.players.length)];
  if (!startingPlayer) return 'A starting player could not be selected';
  beginTurn(state, startingPlayer.id, now);
  return undefined;
}

function changeRole(state: RoomState, playerId: string, role: 'player' | 'spectator'): string | undefined {
  if (state.phase !== 'lobby') return 'Roles can only be changed in the lobby';
  const player = getPlayer(state, playerId);
  const spectator = state.spectators.find((candidate) => candidate.id === playerId);
  if (role === 'spectator' && player) {
    if (player.id === state.hostId) {
      state.spectators.push({ id: player.id, sessionIds: player.sessionIds, name: player.name, connected: true, left: false });
      state.players = state.players.filter((candidate) => candidate.id !== player.id);
      transferHost(state);
      return undefined;
    }
    state.spectators.push({ id: player.id, sessionIds: player.sessionIds, name: player.name, connected: player.connected, left: false });
    state.players = state.players.filter((candidate) => candidate.id !== player.id);
  } else if (role === 'player' && spectator) {
    state.players.push({
      id: spectator.id,
      sessionIds: spectator.sessionIds,
      name: spectator.name,
      connected: spectator.connected,
      away: false,
      awayAt: null,
      kicked: false,
      left: false,
      table: [],
      hand: []
    });
    state.spectators = state.spectators.filter((candidate) => candidate.id !== spectator.id);
  }
  return undefined;
}

function currentMainPlayer(state: RoomState, actorId: string): RoomPlayer | undefined {
  if (state.phase !== 'playing' || state.pendingAction || state.activePlayerId !== actorId) return undefined;
  return getPlayer(state, actorId);
}

function doAction(
  state: RoomState,
  actor: RoomPlayer,
  intent: Extract<RoomIntent, { t: 'action' }>,
  now: number
): string | undefined {
  const handIndex = actor.hand.findIndex((card) => card.id === intent.cardId);
  const actionCard = actor.hand[handIndex];
  if (!actionCard || actionCard.kind !== 'action' || actionCard.action !== intent.kind) {
    return 'That action card is not in your Hand';
  }
  if (intent.kind === 'CONCEAL' ? intent.targetId !== actor.id : intent.targetId === actor.id) {
    return intent.kind === 'CONCEAL' ? 'CONCEAL targets your own Table' : `${intent.kind} must target an opponent`;
  }
  if (intent.kind === 'STEAL' && !state.players.some((opponent) =>
    opponent.id !== actor.id && opponent.table.some((slot) => slot.revealed)
  )) {
    return 'No face-up cards to steal';
  }
  if (intent.kind === 'REVEAL' && !state.players.some((opponent) =>
    opponent.id !== actor.id && opponent.table.some((slot) => !slot.revealed)
  )) {
    return 'No concealed cards to reveal';
  }
  const target = getPlayer(state, intent.targetId);
  const targetSlot = target?.table[intent.slot];
  if (!target || !targetSlot) return 'Target Table slot was not found';
  if (intent.kind === 'CONCEAL' && targetSlot.revealed !== true) return 'CONCEAL requires a revealed Table card';
  if (intent.kind === 'REVEAL' && targetSlot.revealed) return 'REVEAL requires a concealed Table card';
  if (intent.kind === 'STEAL' && !targetSlot.revealed) return "Face-down cards can't be stolen";
  if (intent.kind === 'STEAL' && targetSlot.card.kind !== 'normal' && targetSlot.card.kind !== 'teal') {
    return 'Only Normal or TEAL cards can be stolen';
  }
  // A Table can never hold more than nine cards. Normal play resolves a STEAL
  // into Hand when the Table is full; a legacy room already over the limit is
  // still rejected so it cannot become worse.
  if (intent.kind === 'STEAL' && actor.table.length > 9) {
    return 'Table cannot hold more than 9 cards; move a card to your Hand first';
  }

  actor.hand.splice(handIndex, 1);
  const action: InterruptActionIntent = {
    id: `i-${randomFor(state)().toString(16).slice(2)}`,
    kind: intent.kind,
    actorId: actor.id,
    targetId: intent.targetId,
    targetCardId: targetSlot.card.id
  };
  const remaining = Math.max(0, (state.turnEndsAt ?? now) - now);
  state.turnRemainingMs = remaining;
  state.turnEndsAt = null;
  state.pendingAction = { actionCard, interrupt: { ...action, endsAt: now, appeals: [], responderIds: [], passedIds: [] }, appealCards: [] };
  const outcome = openInterrupt(action, state.players, now);
  if (outcome.status === 'resolved') {
    state.lastInterruptResult = { kind: intent.kind, outcome: 'resolved', resolvedAt: now, appealDepth: 0, appealedBy: null };
    const result = { status: 'resolved' as const, reason: 'no-appeal-available' as const };
    continueAfterInterrupt(state, result, now);
  } else {
    state.pendingAction.interrupt = outcome.interrupt;
  }
  return undefined;
}

/**
 * Freezes every server deadline. Absolute timestamps are cleared (or set to a
 * sentinel for the interrupt, whose schema requires a number) and each
 * remaining duration is captured so resume can rebuild `now + remaining`.
 */
function pauseGame(state: RoomState, now: number): void {
  const remaining: PauseRemaining = {
    turn: state.turnEndsAt !== null ? Math.max(0, state.turnEndsAt - now) : state.turnRemainingMs,
    interrupt: state.pendingAction && state.pendingAction.interrupt.endsAt !== null
      ? Math.max(0, state.pendingAction.interrupt.endsAt - now)
      : null,
    away: {},
    rejoin: {}
  };
  for (const player of state.players) {
    if (player.awayAt !== null) remaining.away[player.id] = Math.max(0, player.awayAt - now);
    player.awayAt = null;
  }
  for (const request of state.rejoinRequests) {
    remaining.rejoin[request.id] = Math.max(0, request.expiresAt - now);
  }
  state.paused = true;
  state.pauseRemaining = remaining;
  state.turnEndsAt = null;
  state.turnRemainingMs = remaining.turn;
  if (state.pendingAction) {
    // No absolute deadline while paused; the frozen remaining time lives in
    // `pauseRemaining.interrupt` until resume re-arms it.
    state.pendingAction.interrupt = { ...state.pendingAction.interrupt, endsAt: null };
  }
}

/** Re-arms every previously frozen deadline as `now + remaining`. */
function resumeGame(state: RoomState, now: number): void {
  const remaining = state.pauseRemaining;
  for (const player of state.players) {
    const away = remaining?.away[player.id];
    player.awayAt = away === undefined ? null : now + away;
  }
  for (const request of state.rejoinRequests) {
    const left = remaining?.rejoin[request.id];
    if (left !== undefined) request.expiresAt = now + left;
  }
  if (state.pendingAction && remaining?.interrupt !== null && remaining?.interrupt !== undefined) {
    state.pendingAction.interrupt = { ...state.pendingAction.interrupt, endsAt: now + remaining.interrupt };
  }
  if (state.activePlayerId !== null && !state.pendingAction) {
    state.turnEndsAt = now + (remaining?.turn ?? state.turnDurationSeconds * 1000);
    state.turnRemainingMs = null;
  } else if (state.pendingAction && state.pendingAction.interrupt.appeals.length > 0) {
    // A chain already in flight keeps the turn's remaining time alive while the
    // current appeal link re-arms its own 30s window. `turnRemainingMs` is kept
    // so the turn can resume with the correct preserved remainder when the chain ends.
    state.turnEndsAt = now + (remaining?.turn ?? state.turnRemainingMs ?? 0);
    state.turnRemainingMs = remaining?.turn ?? state.turnRemainingMs ?? 0;
  } else {
    // The first interrupt link pauses the turn timer entirely until the chain ends.
    state.turnEndsAt = null;
    state.turnRemainingMs = remaining?.turn ?? state.turnRemainingMs;
  }
  state.paused = false;
  state.pauseRemaining = null;
}

/**
 * Resets a finished room to its just-created lobby state while keeping the
 * still-present people. The Worker supplies a fresh seed so the next Start is a
 * new shuffle. Members who left, disconnected, or went away are dropped and
 * their names / Player N numbers become available again.
 */
export function returnToLobby(state: RoomState, actorId: string, freshSeed: string): ReduceResult {
  if (actorId !== state.hostId) return { state, error: 'Only the host can return to the lobby' };
  if (state.phase !== 'finished') return { state, error: "The game isn't over yet" };

  return { state: resetRoomToLobby(state, freshSeed, false) };
}

export function migrateRoomRulesVersion(state: RoomState, freshSeed: string): RoomState {
  if (state.rulesVersion !== 1) return state;
  if (state.phase === 'lobby') {
    return { ...structuredClone(state), rulesVersion: 2, rulesMigrationNotice: false };
  }
  return resetRoomToLobby(state, freshSeed, true);
}

function resetRoomToLobby(state: RoomState, freshSeed: string, migration: boolean): RoomState {
  const next = structuredClone(state);
  next.players = next.players.filter((player) =>
    (migration ? next.hostId === player.id : player.id === state.hostId)
      || (player.connected && !player.away && !player.left && !player.kicked)
  );
  next.spectators = next.spectators.filter((spectator) => spectator.connected && !spectator.left);
  if (!next.players.some((player) => player.id === next.hostId) && !next.spectators.some((spectator) => spectator.id === next.hostId)) {
    transferHost(next);
  }

  next.phase = 'lobby';
  next.deck = [];
  next.activePlayerId = null;
  next.turnNumber = 0;
  next.turnEndsAt = null;
  next.turnRemainingMs = null;
  next.pendingAction = null;
  next.lastInterruptResult = null;
  next.winnerId = null;
  next.winningSets = null;
  next.paused = false;
  next.pauseRemaining = null;
  next.rejoinRequests = [];
  next.skipAfterInterrupt = false;
  next.randomSeed = freshSeed;
  next.randomCounter = 0;
  next.rulesVersion = 2;
  next.rulesMigrationNotice = migration;
  for (const player of next.players) {
    player.table = [];
    player.hand = [];
    player.away = false;
    player.awayAt = null;
    player.kicked = false;
    player.left = false;
  }
  for (const spectator of next.spectators) spectator.left = false;
  return next;
}

/**
 * Leave Lobby: remove the member (or, for the winner, mark them as left so the
 * remaining people can still render Game Over until the reset). Host succession
 * runs when needed, and an empty room is reported for deletion by the Worker.
 */
export function leaveRoom(state: RoomState, actorId: string): LeaveRoomResult {
  if (state.phase === 'playing') {
    return { result: { state, error: 'Leave Lobby is only available after the game ends' } };
  }
  const member = getParticipant(state, actorId);
  if (!member) return { result: { state, error: 'You are not a member of this room' } };

  const next = structuredClone(state);
  const player = next.players.find((candidate) => candidate.id === actorId);
  const spectator = next.spectators.find((candidate) => candidate.id === actorId);
  const wasHost = next.hostId === actorId;
  const keepForGameOver = Boolean(player && next.phase === 'finished' && next.winnerId === player.id);

  if (player) {
    if (keepForGameOver) {
      player.left = true;
      player.connected = false;
      player.away = true;
      player.awayAt = null;
      player.sessionIds = [];
    } else {
      next.players = next.players.filter((candidate) => candidate.id !== actorId);
    }
  }
  if (spectator) next.spectators = next.spectators.filter((candidate) => candidate.id !== actorId);

  const remaining = [...next.players, ...next.spectators].filter((candidate) =>
    !candidate.left && !('kicked' in candidate && candidate.kicked)
  );
  if (remaining.length === 0) {
    return { result: { state: next }, removedId: actorId, roomDeleted: true };
  }
  if (wasHost) transferHost(next);
  return { result: { state: next }, removedId: actorId };
}

export function reduceRoom(state: RoomState, actorId: string, intent: RoomIntent, now: number): ReduceResult {
  const actor = getParticipant(state, actorId);
  if (!actor) return { state, error: 'You are not a member of this room' };
  const next = structuredClone(state);
  const nextPlayer = getPlayer(next, actorId);

  if (intent.t === 'setRole') {
    const error = changeRole(next, actorId, intent.role);
    return error ? { state, error } : { state: next };
  }

  if (intent.t === 'setTurnTimer') {
    if (actorId !== state.hostId) return { state, error: 'Only the host can change the turn timer' };
    if (state.phase !== 'lobby') return { state, error: 'The turn timer can only be changed in the lobby' };
    if (!validTimer(intent.seconds)) return { state, error: 'Turn timer must be between 15 and 180 seconds' };
    next.turnDurationSeconds = intent.seconds;
    return { state: next };
  }

  if (intent.t === 'start') {
    if (actorId !== state.hostId) return { state, error: 'Only the host can start the game' };
    const error = startGame(next, now);
    return error ? { state, error } : { state: next };
  }

  if (intent.t === 'pause') {
    if (actorId !== state.hostId) return { state, error: 'Only the host can pause the game' };
    if (state.phase !== 'playing') return { state, error: 'The game can only be paused during play' };
    if (state.paused) return { state, error: 'The game is already paused' };
    pauseGame(next, now);
    return { state: next };
  }

  if (intent.t === 'resume') {
    if (actorId !== state.hostId) return { state, error: 'Only the host can resume the game' };
    if (!state.paused) return { state, error: 'The game is not paused' };
    resumeGame(next, now);
    return { state: next };
  }

  if (next.paused) return { state, error: 'Game is paused' };

  if (intent.t === 'endTurn') {
    if (!currentMainPlayer(state, actorId)) return { state, error: 'Only the active player can end their Main phase' };
    if (next.players.some((player) => player.table.length > 9)) {
      return { state, error: 'A Table cannot hold more than 9 cards' };
    }
    finishTurn(next, now);
    return { state: next };
  }


  if (intent.t === 'appeal' || intent.t === 'pass') {
    const pending = state.pendingAction;
    if (!pending) return { state, error: 'There is no interrupt to respond to' };
    if (pending.interrupt.endsAt !== null && now >= pending.interrupt.endsAt) {
      return { state, error: 'The interrupt window has ended' };
    }
    const eligible = eligibleResponders(pending.interrupt);
    if (!eligible.includes(actorId)) {
      return { state, error: 'You are not eligible to respond to this interrupt' };
    }
    if (pending.interrupt.appeals.length === 0 && pending.interrupt.passedIds.includes(actorId)) {
      return { state, error: 'You have already passed this interrupt' };
    }
    let appealCard: Card | undefined;
    if (intent.t === 'appeal') {
      const handIndex = nextPlayer?.hand.findIndex((card) => card.id === intent.cardId) ?? -1;
      appealCard = nextPlayer?.hand[handIndex];
      if (!appealCard || appealCard.kind !== 'action' || appealCard.action !== 'APPEAL') {
        return { state, error: 'APPEAL card is not in your Hand' };
      }
      nextPlayer?.hand.splice(handIndex, 1);
    }
    const result = respondToInterrupt(pending.interrupt, actorId, intent.t, now, appealCard?.id);
    if (result.status === 'resolved') {
      finishInterruptChain(next, result.reason, now, result.appealedBy ?? null);
    } else {
      // A new link opened. Persist it (with the played appeal card), then
      // auto-end if the sole next eligible responder holds no APPEAL.
      next.pendingAction = {
        ...pending,
        interrupt: result.interrupt,
        appealCards: appealCard ? [...pending.appealCards, appealCard] : pending.appealCards
      };
      const nextEligible = eligibleResponders(result.interrupt);
      if (nextEligible.length === 1) {
        const nextResponder = getPlayer(next, nextEligible[0]);
        const holdsAppeal = nextResponder?.hand.some((card) => card.kind === 'action' && card.action === 'APPEAL') ?? false;
        if (!holdsAppeal) {
          finishInterruptChain(next, 'all-passed', now);
        }
      }
    }
    return { state: next };
  }

  if (intent.t === 'place') {
    const player = currentMainPlayer(state, actorId);
    if (!player || !nextPlayer) return { state, error: 'Only the active player can place a card during Main' };
    const handIndex = nextPlayer.hand.findIndex((card) => card.id === intent.cardId);
    const card = nextPlayer.hand[handIndex];
    if (handIndex < 0 || !card || (card.kind !== 'normal' && card.kind !== 'teal')) {
      return { state, error: 'Only Normal and TEAL cards can be moved to your Table' };
    }
    if (intent.slot < 0 || intent.slot > 8) return { state, error: 'Table slot is out of range' };
    // Defensive: a Table can never hold more than nine cards. Normal play
    // cannot produce this state (a ninth-card swap replaces a card), but an
    // old persisted room must not grow any further.
    if (player.table.length > 9) return { state, error: 'Table cannot hold more than 9 cards' };
    if (player.table.length >= 9) {
      const replaced = nextPlayer.table[intent.slot];
      if (!replaced) return { state, error: 'Choose a Table card to swap with' };
      nextPlayer.hand[handIndex] = replaced.card;
      nextPlayer.table[intent.slot] = { card, revealed: true };
    } else {
      if (intent.slot > player.table.length) return { state, error: 'Table slot is out of range' };
      nextPlayer.hand.splice(handIndex, 1);
      nextPlayer.table.splice(intent.slot, 0, { card, revealed: true });
    }
    return { state: next };
  }

  if (intent.t === 'toHand') {
    if (!currentMainPlayer(state, actorId) || !nextPlayer) return { state, error: 'Only the active player can move a card to Hand during Main' };
    const slot = nextPlayer.table[intent.slot];
    if (!slot) return { state, error: 'That Table slot is empty' };
    nextPlayer.hand.push(slot.card);
    nextPlayer.table.splice(intent.slot, 1);
    return { state: next };
  }

  if (intent.t === 'action') {
    const player = currentMainPlayer(next, actorId);
    if (!player) return { state, error: 'Actions can only be played by the active player during Main' };
    const error = doAction(next, player, intent, now);
    return error ? { state, error } : { state: next };
  }

  return { state, error: 'Unsupported room action' };
}

export function setParticipantConnected(state: RoomState, participantId: string, connected: boolean, now: number): RoomState {
  const next = structuredClone(state);
  const player = getPlayer(next, participantId);
  if (player) {
    if (player.left) return next;
    player.connected = connected;
    if (connected) {
      player.away = false;
      player.awayAt = null;
      if (next.pauseRemaining) delete next.pauseRemaining.away[participantId];
    } else if (next.paused) {
      // Frozen: start this seat's away clock only once the host resumes.
      player.awayAt = null;
      if (next.pauseRemaining) next.pauseRemaining.away[participantId] = AWAY_AFTER_MS;
    } else {
      player.awayAt = now + AWAY_AFTER_MS;
    }
    if (!connected && participantId === next.hostId) transferHost(next);
    if (connected && next.phase === 'playing' && next.activePlayerId === null && !next.paused && !player.away && !player.kicked) {
      beginTurn(next, player.id, now);
    }
  } else {
    const spectator = next.spectators.find((candidate) => candidate.id === participantId);
    if (spectator && !spectator.left) spectator.connected = connected;
  }
  return next;
}

/**
 * Host management, handled outside the game reducer like kicking and rejoin
 * approval. Valid in the lobby, during play, while paused, and when finished.
 * Only `hostId` changes: the old host keeps their seat, role, pause state, and
 * every pending rejoin request.
 */
export function transferHostTo(state: RoomState, actorId: string, targetId: string): ReduceResult {
  if (actorId !== state.hostId) return { state, error: 'Only the host can transfer host' };
  if (actorId === targetId) return { state, error: 'The host cannot transfer host to themselves' };
  const player = state.players.find((candidate) =>
    candidate.id === targetId && !candidate.kicked && !candidate.left
  );
  const spectator = state.spectators.find((candidate) =>
    candidate.id === targetId && !candidate.left
  );
  const member = player ?? spectator;
  if (!member) return { state, error: 'That member is not in this room' };
  if (!member.connected) return { state, error: 'You can only transfer host to a connected member' };
  const next = structuredClone(state);
  next.hostId = targetId;
  return { state: next };
}

export function kickParticipant(state: RoomState, actorId: string, targetId: string, now: number): ReduceResult {
  if (actorId !== state.hostId) return { state, error: 'Only the host can kick participants' };
  if (actorId === targetId) return { state, error: 'The host cannot kick themselves' };
  const next = structuredClone(state);
  const spectator = next.spectators.find((candidate) => candidate.id === targetId);
  if (spectator) {
    next.spectators = next.spectators.filter((candidate) => candidate.id !== targetId);
    return { state: next };
  }
  const player = getPlayer(next, targetId);
  if (!player) return { state, error: 'Participant was not found' };
  if (next.phase === 'lobby') {
    next.players = next.players.filter((candidate) => candidate.id !== targetId);
  } else {
    player.connected = false;
    player.away = true;
    player.awayAt = null;
    player.kicked = true;
    if (next.activePlayerId === targetId) {
      if (next.pendingAction) next.skipAfterInterrupt = true;
      else if (!next.paused) finishTurn(next, now);
    }
  }
  return { state: next };
}

function resolveExpiredPendingAction(state: RoomState, now: number): void {
  const pending = state.pendingAction;
  if (!pending || pending.interrupt.endsAt === null || now < pending.interrupt.endsAt) return;
  const expired = expireInterrupt(pending.interrupt, now);
  if (expired.status !== 'resolved') return;
  finishInterruptChain(state, 'expired', now);
}

export function processDeadlines(state: RoomState, now: number): DeadlineResult {
  if (state.paused) return { state, expiredRejoinIds: [] };
  const next = structuredClone(state);
  const expiredRejoinIds = next.rejoinRequests
    .filter((request) => request.expiresAt <= now)
    .map((request) => request.id);
  const expiredRequests = next.rejoinRequests.filter((request) => expiredRejoinIds.includes(request.id));
  next.rejoinRequests = next.rejoinRequests.filter((request) => !expiredRejoinIds.includes(request.id));
  for (const request of expiredRequests) {
    next.spectators.push({
      id: request.spectatorId,
      sessionIds: [request.requesterId],
      name: uniqueSpectatorName(next, request.name),
      connected: true,
      left: false
    });
  }

  for (const player of next.players) {
    if (player.awayAt !== null && player.awayAt <= now) {
      player.away = true;
      player.awayAt = null;
    }
  }

  resolveExpiredPendingAction(next, now);
  const active = next.activePlayerId ? getPlayer(next, next.activePlayerId) : undefined;
  if (next.phase === 'playing' && !next.pendingAction && active?.away) {
    finishTurn(next, now);
  } else if (next.phase === 'playing' && next.turnEndsAt !== null && next.turnEndsAt <= now) {
    finishTurn(next, now);
  }
  return { state: next, expiredRejoinIds };
}

export function nextRoomDeadline(state: RoomState): number | null {
  if (state.paused) return null;
  const deadlines = [
    state.turnEndsAt,
    state.pendingAction?.interrupt.endsAt,
    ...state.players.map((player) => player.awayAt),
    ...state.rejoinRequests.map((request) => request.expiresAt)
  ].filter((deadline): deadline is number => deadline !== null && deadline !== undefined);
  return deadlines.length ? Math.min(...deadlines) : null;
}

export function eligibleAppealIds(interrupt: InterruptState): readonly string[] {
  return eligibleResponders(interrupt);
}

export type PublicInterrupt = {
  id: string;
  kind: InterruptAction;
  actorId: string;
  targetId: string;
  targetCardId: CardId;
  endsAt: number | null;
  /** Number of appeals played so far; the public chain-depth indicator. */
  appealDepth: number;
  /**
   * Players who have already played an APPEAL, oldest first. This is public
   * information once a card is played, and later-link eligibility is derived
   * from it. It never names who *holds* an unplayed APPEAL.
   */
  appealPlayers: string[];
};

export function publicInterrupt(interrupt: InterruptState | null): PublicInterrupt | null {
  if (!interrupt) return null;
  return {
    id: interrupt.id,
    kind: interrupt.kind,
    actorId: interrupt.actorId,
    targetId: interrupt.targetId,
    targetCardId: interrupt.targetCardId,
    endsAt: interrupt.endsAt,
    appealDepth: interrupt.appeals.length,
    appealPlayers: interrupt.appeals.map((appeal) => appeal.playerId)
  };
}
