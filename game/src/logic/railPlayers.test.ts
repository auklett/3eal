import { describe, expect, it } from 'vitest';
import { railPlayers, railPanelIsInteractive, stealRevealTargets } from './railPlayers';
import type { PublicPlayer } from '../shared/protocol';

const player = (id: string, name: string, overrides: Partial<PublicPlayer> = {}): PublicPlayer => ({
  id,
  name,
  connected: true,
  away: false,
  table: [],
  ...overrides
});

describe('players rail', () => {
  const alice = player('00000000-0000-4000-8000-000000000001', 'Alice');
  const bob = player('00000000-0000-4000-8000-000000000002', 'Bob');
  const carol = player('00000000-0000-4000-8000-000000000003', 'Carol');
  const players = [alice, bob, carol];

  it('lists every player including the viewer in fixed seat order', () => {
    const rail = railPlayers(players, alice.id, null);
    expect(rail.map((p) => p.id)).toEqual([alice.id, bob.id, carol.id]);
    expect(rail[0]).toMatchObject({ id: alice.id, isYou: true, isActive: false });
    expect(rail[1]).toMatchObject({ id: bob.id, isYou: false });
    expect(rail[2]).toMatchObject({ id: carol.id, isYou: false });
  });

  it('keeps the same fixed order no matter who is active', () => {
    const byBob = railPlayers(players, alice.id, bob.id);
    const byCarol = railPlayers(players, alice.id, carol.id);
    expect(byBob.map((p) => p.id)).toEqual(byCarol.map((p) => p.id));
    expect(byBob.map((p) => p.id)).toEqual([alice.id, bob.id, carol.id]);
    expect(byBob.find((p) => p.id === bob.id)!.isActive).toBe(true);
    expect(byCarol.find((p) => p.id === carol.id)!.isActive).toBe(true);
    expect(byBob.find((p) => p.id === alice.id)!.isActive).toBe(false);
  });

  it('marks away players without changing their seat', () => {
    const awayBob = { ...bob, away: true };
    const rail = railPlayers([alice, awayBob, carol], alice.id, null);
    expect(rail[1]).toMatchObject({ id: bob.id, isYou: false, away: true });
    expect(rail.map((p) => p.id)).toEqual([alice.id, bob.id, carol.id]);
  });

  it('gives a spectator no viewer panel', () => {
    const spectatorId = '00000000-0000-4000-8000-000000000009';
    const rail = railPlayers(players, spectatorId, alice.id);
    expect(rail.some((p) => p.isYou)).toBe(false);
    expect(rail.find((p) => p.id === alice.id)!.isActive).toBe(true);
  });

  it('excludes the viewer from STEAL and REVEAL targets', () => {
    const rail = railPlayers(players, alice.id, bob.id);
    const targets = stealRevealTargets(rail);
    expect(targets.map((p) => p.id)).toEqual([bob.id, carol.id]);
    expect(targets.some((p) => p.isYou)).toBe(false);
  });

  it('keeps every opponent as a STEAL and REVEAL target', () => {
    const rail = railPlayers(players, alice.id, bob.id);
    const targets = stealRevealTargets(rail);
    expect(targets.every((p) => railPanelIsInteractive(p))).toBe(true);
  });

  it('treats the viewer panel as non-interactive', () => {
    const rail = railPlayers(players, alice.id, null);
    expect(railPanelIsInteractive(rail[0])).toBe(false);
    expect(railPanelIsInteractive(rail[1])).toBe(true);
    expect(railPanelIsInteractive(rail[2])).toBe(true);
  });
});
