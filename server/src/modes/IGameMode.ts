import type { GameEvent, GameSnapshot, PlayerInfo, PlayerInput, RoomPhase, RoomSettings } from '@action24/shared';

export interface IGameMode {
  init(players: PlayerInfo[], settings: RoomSettings): void;
  applyInput(playerId: string, input: PlayerInput): void;
  removePlayer(playerId: string): void;
  step(dtMs: number): GameEvent[];
  getSnapshot(tick: number, phase: RoomPhase, countdownSec: number): GameSnapshot;
  getSnapshotForPlayer?(viewerId: string, baseSnapshot: GameSnapshot): GameSnapshot;
  isGameOver(): { over: boolean; winnerText?: string };
  destroy(): void;
}
