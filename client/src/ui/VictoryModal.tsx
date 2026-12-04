import {
  DEFAULT_ROOM_SETTINGS,
  RACE_CONFIG,
  TANK_CONFIG,
  TEAM_COLORS,
  type GameSnapshot,
  type RoomState,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';
import { TankIcon } from './TankIcon';

export interface VictoryModalProps {
  room: RoomState;
  snapshot: GameSnapshot | null;
  localPlayerId: string | null;
  onRematch?: () => void;
  onLeaveRoom?: () => void;
}

export function VictoryModal({
  room,
  snapshot,
  localPlayerId,
  onRematch,
  onLeaveRoom,
}: VictoryModalProps): JSX.Element {
  const settings = room.settings ?? DEFAULT_ROOM_SETTINGS;
  const mode = snapshot?.mode ?? room.mode;
  const isHost = localPlayerId !== null && room.hostId === localPlayerId;
  const tankWinScore =
    snapshot?.winScore ?? settings.tankWinScore ?? TANK_CONFIG.defaultWinScore;
  const raceTotalLaps =
    snapshot?.totalLaps ?? settings.raceTotalLaps ?? RACE_CONFIG.totalLaps;
  const showTeamScores =
    mode === 'soccer' || (mode === 'tank' && Boolean(snapshot?.teamMode ?? settings.tankTeamMode));

  const entries = room.players
    .map((player) => {
      const score = snapshot?.scores[player.id] ?? player.score ?? 0;
      const car =
        mode === 'race'
          ? snapshot?.entities.find(
              (e) =>
                e.kind === 'car' && (e.ownerId === player.id || e.id === player.id)
            )
          : undefined;
      return {
        player,
        score,
        lap: car?.lap,
      };
    })
    .sort((a, b) => b.score - a.score || a.player.slot - b.player.slot);

  const teamScores = showTeamScores
    ? snapshot?.teamScores
    : undefined;

  const fallbackWinnerText = (() => {
    if (showTeamScores && teamScores) {
      if (teamScores[0] > teamScores[1]) return 'Red Team Wins!';
      if (teamScores[1] > teamScores[0]) return 'Blue Team Wins!';
      return 'Match Over';
    }
    const topEntry = entries[0];
    return topEntry ? `${topEntry.player.name} Wins!` : 'Match Over';
  })();
  const winnerText = snapshot?.winnerText || fallbackWinnerText;

  const formatScoreLabel = (score: number, lap?: number): string => {
    if (mode === 'tank') {
      return `${score} / ${tankWinScore}`;
    }
    if (mode === 'race') {
      if (score >= raceTotalLaps) {
        return `${raceTotalLaps}/${raceTotalLaps} Laps`;
      }
      if (lap !== undefined) {
        return `Lap ${Math.min(raceTotalLaps, Math.max(1, lap))}/${raceTotalLaps}`;
      }
      return `${score}/${raceTotalLaps} Laps`;
    }
    return `${score} ${score === 1 ? 'Goal' : 'Goals'}`;
  };

  return (
    <div className="animate-victory-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#181715]/60 p-4 backdrop-blur-[3px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="victory-modal-title"
        className="animate-victory-enter max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5"
      >
        <div className="pb-3.5 text-center">
          {winnerText !== 'Match Over' && (
            <span className="text-xs font-bold tracking-wider text-[#D97706] uppercase">
              Match Over
            </span>
          )}
          <h2
            id="victory-modal-title"
            className="mt-1 text-2xl font-black tracking-tight text-[#F5F5F4] sm:text-3xl text-balance"
          >
            {winnerText}
          </h2>
        </div>

        {showTeamScores && teamScores && (
          <div className="flex items-center justify-center gap-5 border-t border-[#3A3631] py-3">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: TEAM_COLORS[0] }}
              />
              <span className="text-xs font-bold text-[#A8A29E]">Red</span>
              <span className="font-mono text-xl font-bold text-[#F5F5F4] tabular-nums">
                {teamScores[0]}
              </span>
            </div>
            <span className="text-xs font-semibold text-[#A8A29E]">–</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xl font-bold text-[#F5F5F4] tabular-nums">
                {teamScores[1]}
              </span>
              <span className="text-xs font-bold text-[#A8A29E]">Blue</span>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: TEAM_COLORS[1] }}
              />
            </div>
          </div>
        )}

        <div className="divide-y divide-[#3A3631] border-y border-[#3A3631]">
          {entries.map(({ player, score, lap }, index) => {
            const isLocal = player.id === localPlayerId;
            const displayColor = showTeamScores ? TEAM_COLORS[player.team] : player.color;
            const stats = mode === 'tank' || mode === 'royale' ? snapshot?.matchStats?.[player.id] : undefined;
            const accuracyPct =
              stats && stats.shotsFired > 0
                ? Math.round((stats.hits / stats.shotsFired) * 100)
                : 0;
            return (
              <div
                key={player.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-6 shrink-0 font-mono text-xs font-bold text-[#A8A29E] tabular-nums">
                    #{index + 1}
                  </span>
                  {mode === 'tank' || mode === 'royale' ? (
                    <TankIcon
                      color={displayColor}
                      customization={player.tankCustomization}
                      className="h-5 w-7 shrink-0"
                    />
                  ) : (
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: player.color }}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate text-sm font-bold text-[#F5F5F4]">
                        {player.name}
                      </span>
                      {isLocal && (
                        <span className="text-xs font-medium text-[#D97706]">You</span>
                      )}
                      {player.isBot && (
                        <span className="rounded bg-[#2C2925] px-1.5 py-0.5 text-[11px] font-semibold text-[#A8A29E]">
                          Bot
                        </span>
                      )}
                      {showTeamScores && (
                        <span className="text-[11px] font-semibold text-[#A8A29E]">
                          {player.team === 0 ? 'Red' : 'Blue'}
                        </span>
                      )}
                    </div>
                    {stats && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-medium text-[#A8A29E] tabular-nums">
                        <span>
                          {stats.kills} {stats.kills === 1 ? 'kill' : 'kills'}
                        </span>
                        <span>{accuracyPct}% acc</span>
                        <span>
                          {stats.shotsFired} {stats.shotsFired === 1 ? 'shot' : 'shots'}
                        </span>
                        {stats.bankKills > 0 && (
                          <span className="font-semibold text-[#D97706]">
                            {stats.bankKills} {stats.bankKills === 1 ? 'bank shot' : 'bank shots'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <span className="shrink-0 font-mono text-sm font-bold text-[#F5F5F4] tabular-nums">
                  {formatScoreLabel(score, lap)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          {isHost ? (
            <button
              type="button"
              onClick={() => (onRematch ? onRematch() : socketClient.rematch())}
              className="flex-1 rounded-[12px] bg-[#D97706] px-5 py-3 text-sm font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] cursor-pointer"
            >
              Rematch
            </button>
          ) : (
            <div className="flex flex-1 items-center justify-center rounded-[12px] bg-[#2C2925] px-4 py-3 text-sm font-medium text-[#A8A29E]">
              Waiting for host
            </div>
          )}

          <button
            type="button"
            onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
            className="rounded-[12px] border border-[#3A3631] bg-[#2C2925] px-5 py-3 text-sm font-bold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] active:scale-[0.98] cursor-pointer"
          >
            Exit
          </button>
        </div>
      </div>
    </div>
  );
}
