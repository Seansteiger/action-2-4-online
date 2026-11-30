import {
  DEFAULT_ROOM_SETTINGS,
  RACE_CONFIG,
  TANK_CONFIG,
  TEAM_COLORS,
  type GameSnapshot,
  type RoomState,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';

export interface VictoryModalProps {
  room: RoomState;
  snapshot: GameSnapshot;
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
  const isHost = localPlayerId !== null && room.hostId === localPlayerId;
  const tankWinScore =
    snapshot.winScore ?? settings.tankWinScore ?? TANK_CONFIG.defaultWinScore;
  const raceTotalLaps =
    snapshot.totalLaps ?? settings.raceTotalLaps ?? RACE_CONFIG.totalLaps;
  const showTeamScores =
    snapshot.mode === 'soccer' || Boolean(snapshot.teamMode ?? settings.tankTeamMode);

  const entries = room.players
    .map((player) => {
      const score = snapshot.scores[player.id] ?? player.score ?? 0;
      const car =
        snapshot.mode === 'race'
          ? snapshot.entities.find(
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

  const formatScoreLabel = (score: number, lap?: number): string => {
    if (snapshot.mode === 'tank') {
      return `${score} of ${tankWinScore}`;
    }
    if (snapshot.mode === 'race') {
      if (score >= raceTotalLaps) {
        return `Finished (${raceTotalLaps}/${raceTotalLaps})`;
      }
      if (lap !== undefined) {
        return `Lap ${Math.min(raceTotalLaps, Math.max(1, lap))}/${raceTotalLaps}`;
      }
      return `${score} / ${raceTotalLaps} Laps`;
    }
    return `${score} ${score === 1 ? 'Goal' : 'Goals'}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="victory-modal-title"
        className="animate-modal-enter w-full max-w-lg rounded-2xl border border-stone-700 bg-stone-900 p-5 shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_1px_0_0_rgba(255,255,255,0.06)] sm:p-7"
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-2 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-6 w-6">
              <path d="M8 21h8M12 17v4" strokeLinecap="round" />
              <path d="M7 4h10v6a5 5 0 0 1-10 0V4z" />
              <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
            </svg>
          </div>
          <span className="text-xs font-black tracking-widest text-amber-400 uppercase">
            Match Over
          </span>
          <h2
            id="victory-modal-title"
            className="mt-1 text-3xl font-black tracking-tight text-stone-50 sm:text-4xl"
          >
            {snapshot.winnerText || 'Match Over'}
          </h2>
        </div>

        {showTeamScores && snapshot.teamScores && (
          <div className="mt-5 flex items-center justify-center gap-6 rounded-xl border border-stone-800 bg-[#171514] px-5 py-3">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: TEAM_COLORS[0] }}
              />
              <span className="text-xs font-black tracking-wider text-red-400 uppercase">
                RED
              </span>
              <span className="font-mono text-2xl font-black text-white tabular-nums">
                {snapshot.teamScores[0]}
              </span>
            </div>
            <span className="font-mono text-sm font-bold text-stone-500">VS</span>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-2xl font-black text-white tabular-nums">
                {snapshot.teamScores[1]}
              </span>
              <span className="text-xs font-black tracking-wider text-blue-400 uppercase">
                BLUE
              </span>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: TEAM_COLORS[1] }}
              />
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2">
          {entries.map(({ player, score, lap }, index) => {
            const isLocal = player.id === localPlayerId;
            return (
              <div
                key={player.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                  isLocal
                    ? 'border-amber-500/60 bg-stone-800/80'
                    : 'border-stone-800 bg-[#171514]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-6 font-mono text-sm font-black text-stone-400 tabular-nums">
                    #{index + 1}
                  </span>
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                    style={{ backgroundColor: player.color }}
                  />
                  <span className="truncate text-sm font-extrabold text-stone-100">
                    {player.name}
                  </span>
                  {isLocal && (
                    <span className="text-xs font-semibold text-amber-400">(You)</span>
                  )}
                  {player.isBot && (
                    <span className="rounded bg-stone-700/80 px-1.5 py-0.5 text-[10px] font-black tracking-wider text-stone-200 uppercase">
                      BOT
                    </span>
                  )}
                  {showTeamScores && (
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-black tracking-wider uppercase ${
                        player.team === 0
                          ? 'border-red-500/40 bg-red-600/25 text-red-300'
                          : 'border-blue-500/40 bg-blue-600/25 text-blue-300'
                      }`}
                    >
                      {player.team === 0 ? 'RED' : 'BLUE'}
                    </span>
                  )}
                </div>

                <span className="shrink-0 font-mono text-sm font-black text-amber-300 tabular-nums">
                  {formatScoreLabel(score, lap)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          {isHost ? (
            <button
              type="button"
              onClick={() => (onRematch ? onRematch() : socketClient.rematch())}
              className="flex-1 rounded-xl bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 px-6 py-3.5 text-base font-black tracking-wider text-stone-950 uppercase shadow-[0_6px_20px_rgba(234,88,12,0.35),inset_0_1px_0_0_rgba(255,255,255,0.35)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              Rematch
            </button>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2.5 rounded-xl border border-stone-800 bg-[#171514] px-5 py-3.5 text-sm font-bold text-stone-300">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
              <span>Waiting for host to rematch...</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
            className="rounded-xl border border-stone-700 bg-stone-800 px-5 py-3.5 text-sm font-extrabold tracking-wide text-stone-200 uppercase transition-[transform,background-color,border-color,color] duration-150 hover:border-red-500/70 hover:bg-red-950/60 hover:text-white active:scale-[0.98] cursor-pointer"
          >
            Exit Room
          </button>
        </div>
      </div>
    </div>
  );
}
