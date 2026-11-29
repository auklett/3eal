import type { PublicPlayer } from '../shared/protocol';

export interface RailPlayer {
  id: string;
  name: string;
  connected: boolean;
  away: boolean;
  /** True for the viewer's own panel. Spectators never match, so they get no
   *  viewer panel at all. */
  isYou: boolean;
  /** True when this player is the active player this turn. */
  isActive: boolean;
}

/** The players rail always lists every player in the room's fixed `players`
 *  list order. Panels never reorder or rotate per turn; only the `isActive`
 *  flag moves between seats. */
export function railPlayers(
  players: PublicPlayer[],
  selfId: string | null,
  activePlayerId: string | null
): RailPlayer[] {
  return players.map((player) => ({
    id: player.id,
    name: player.name,
    connected: player.connected,
    away: player.away,
    isYou: player.id === selfId,
    isActive: player.id === activePlayerId
  }));
}

/** STEAL and REVEAL target lists never include the viewer's own seat. */
export function stealRevealTargets(rail: RailPlayer[]): RailPlayer[] {
  return rail.filter((player) => !player.isYou);
}

/** Only non-viewer panels are interactive (they open the Table modal and
 *  accept targeting taps). The viewer's panel is inert everywhere. */
export function railPanelIsInteractive(player: RailPlayer): boolean {
  return !player.isYou;
}
