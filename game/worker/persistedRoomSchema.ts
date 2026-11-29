import { z } from 'zod';
import { ACTIONS, COLORS, SHAPES } from '@3eal/engine';

const normalCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('normal'),
  color: z.enum(COLORS),
  number: z.union([
    z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5),
    z.literal(6), z.literal(7), z.literal(8), z.literal(9)
  ]),
  shape: z.enum(SHAPES)
}).strict();
const tealCardSchema = z.object({ id: z.string().min(1), kind: z.literal('teal') }).strict();
const actionCardSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('action'),
  action: z.enum(ACTIONS)
}).strict();
const cardSchema = z.discriminatedUnion('kind', [normalCardSchema, tealCardSchema, actionCardSchema]);

const tableCardSchema = z.discriminatedUnion('kind', [normalCardSchema, tealCardSchema]);

const interruptSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['CONCEAL', 'STEAL', 'REVEAL']),
  actorId: z.string().uuid(),
  targetId: z.string().uuid(),
  targetCardId: z.string().min(1),
  // `null` while the host has the game paused: there is no live deadline then.
  endsAt: z.number().int().nullable(),
  // Appeals played in this chain, oldest first. Defaulted for older rows.
  appeals: z.array(z.object({ playerId: z.string().uuid(), cardId: z.string().min(1) })).default([]),
  responderIds: z.array(z.string().uuid()),
  passedIds: z.array(z.string().uuid())
}).strict();

export const persistedRoomSchema = z.object({
  roomCode: z.string().regex(/^[A-Z0-9]{4,6}$/),
  rulesVersion: z.number().int().positive().default(1),
  rulesMigrationNotice: z.boolean().default(false),
  phase: z.enum(['lobby', 'playing', 'finished']),
  hostId: z.string().uuid(),
  players: z.array(z.object({
    id: z.string().uuid(),
    sessionIds: z.array(z.string().uuid()),
    name: z.string().trim().min(1).max(24),
    connected: z.boolean(),
    away: z.boolean(),
    awayAt: z.number().int().nullable(),
    kicked: z.boolean(),
    // Defaulted so rooms persisted before Leave Lobby still load.
    left: z.boolean().default(false),
    table: z.array(z.object({
      card: tableCardSchema,
      revealed: z.boolean()
    }).strict()),
    hand: z.array(cardSchema)
  }).strict()),
  spectators: z.array(z.object({
    id: z.string().uuid(),
    sessionIds: z.array(z.string().uuid()),
    name: z.string().trim().min(1).max(64),
    connected: z.boolean(),
    left: z.boolean().default(false)
  }).strict()),
  turnDurationSeconds: z.number().int().min(15).max(180),
  deck: z.array(cardSchema),
  activePlayerId: z.string().uuid().nullable(),
  turnNumber: z.number().int().nonnegative(),
  turnEndsAt: z.number().int().nullable(),
  turnRemainingMs: z.number().int().nonnegative().nullable(),
  pendingAction: z.object({
    actionCard: actionCardSchema,
    interrupt: interruptSchema,
    // Appeal cards played in the chain, held out of play until it ends.
    appealCards: z.array(cardSchema).default([])
  }).strict().nullable(),
  lastInterruptResult: z.object({
    kind: z.enum(['CONCEAL', 'STEAL', 'REVEAL']),
    outcome: z.enum(['appealed', 'resolved', 'expired']),
    // Defaulted for rows written before the transient result notice existed.
    resolvedAt: z.number().int().default(0),
    // Number of appeals in the chain; defaulted for older rows.
    appealDepth: z.number().int().nonnegative().default(0),
    // The decisive / last appealer, or null; defaulted for older rows.
    appealedBy: z.string().uuid().nullable().default(null),
    // Private STEAL-actor marker; null for every other action and old rows.
    stolenToHandBy: z.string().uuid().nullable().default(null)
  }).strict().nullable(),
  winnerId: z.string().uuid().nullable(),
  // Defaulted so rows persisted before the pause / winning-sets change still
  // parse; they simply had none of these fields.
  winningSets: z.array(z.array(z.string().min(1))).nullable().default(null),
  paused: z.boolean().default(false),
  pauseRemaining: z.object({
    turn: z.number().int().nonnegative().nullable(),
    interrupt: z.number().int().nonnegative().nullable(),
    away: z.record(z.string(), z.number().int().nonnegative()),
    rejoin: z.record(z.string(), z.number().int().nonnegative())
  }).strict().nullable().default(null),
  randomSeed: z.string().min(1),
  randomCounter: z.number().int().nonnegative(),
  rejoinRequests: z.array(z.object({
    id: z.string().uuid(),
    requesterId: z.string().uuid(),
    spectatorId: z.string().uuid(),
    playerId: z.string().uuid(),
    name: z.string().trim().min(1).max(24),
    expiresAt: z.number().int()
  }).strict()),
  skipAfterInterrupt: z.boolean(),
  turnRefillCount: z.number().int().nonnegative().default(0)
}).strict();
