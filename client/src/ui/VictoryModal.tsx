import {
  DEFAULT_ROOM_SETTINGS,
  TANK_CONFIG,
  TEAM_COLORS,
  TEAM_NAMES,
  type GameSnapshot,
  type RoomState,
  type TeamId,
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

const TEAM_BADGE_CLASSES: Record<TeamId, string> = {
  0: 'bg-red-950/50 text-red-300',
  1: 'bg-blue-950/50 text-blue-300',
  2: 'bg-emerald-950/50 text-emerald-300',
};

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
  const tankFormat = snapshot?.tankFormat ?? settings.tankFormat;
  const showTeamScores =
    mode === 'tank' &&
    Boolean(
      snapshot?.teamMode ??
        (settings.tankTeamMode ||
          tankFormat === '2v2' ||
          tankFormat === '3v3' ||
          tankFormat === '2v2v2')
    );
  const isTriTeam =
    showTeamScores &&
    (tankFormat === '2v2v2' || (snapshot?.teamScores?.length ?? 0) === 3);

  const entries = room.players
    .map((player) => {
      const score = snapshot?.scores[player.id] ?? player.score ?? 0;
      return {
        player,
        score,
      };
    })
    .sort((a, b) => b.score - a.score || a.player.slot - b.player.slot);

  const teamScores = showTeamScores
    ? snapshot?.teamScores
    : undefined;

  const fallbackWinnerText = (() => {
    if (showTeamScores && teamScores) {
      const maxScore = Math.max(...teamScores);
      const leaders = teamScores
        .map((s, idx) => ({ s, idx }))
        .filter((item) => item.s === maxScore);
      if (leaders.length === 1) {
        const teamName = TEAM_NAMES[leaders[0].idx as TeamId] ?? 'Team';
        return `${teamName} Team Wins!`;
      }
      return 'Match Over';
    }
    const topEntry = entries[0];
    return topEntry ? `${topEntry.player.name} Wins!` : 'Match Over';
  })();
  const winnerText = snapshot?.winnerText || fallbackWinnerText;
  const isCompact = entries.length > 4;

  const formatScoreLabel = (score: number): string =>
    mode === 'royale'
      ? `${score} ${score === 1 ? 'kill' : 'kills'}`
      : `${score} / ${tankWinScore}`;

  return (
    <div className="animate-victory-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#181715]/60 p-4 backdrop-blur-[3px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="victory-modal-title"
        className="animate-victory-enter max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5"
      >
        <div className={`${isCompact ? 'pb-2.5' : 'pb-3.5'} text-center`}>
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
          isTriTeam ? (
            <div className={`grid grid-cols-3 gap-2 border-t border-[#3A3631] ${isCompact ? 'py-2' : 'py-3'}`}>
              {([0, 1, 2] as const).map((teamId) => (
                <div
                  key={teamId}
                  className="flex items-center justify-center gap-2 rounded-[10px] border border-[#3A3631] bg-[#181715]/60 px-2.5 py-1.5"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: TEAM_COLORS[teamId] }}
                  />
                  <span className="text-xs font-bold text-[#A8A29E]">
                    {TEAM_NAMES[teamId]}
                  </span>
                  <span className="font-mono text-lg font-bold text-[#F5F5F4] tabular-nums sm:text-xl">
                    {teamScores[teamId] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className={`flex items-center justify-center gap-5 border-t border-[#3A3631] ${isCompact ? 'py-2' : 'py-3'}`}>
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
              <span className="text-xs font-semibold text-[#A8A29E]">vs</span>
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
          )
        )}

        <div className="divide-y divide-[#3A3631] border-y border-[#3A3631]">
          {entries.map(({ player, score }, index) => {
            const isLocal = player.id === localPlayerId;
            const displayColor = showTeamScores
              ? TEAM_COLORS[player.team % TEAM_COLORS.length]
              : player.color;
            const stats = snapshot?.matchStats?.[player.id];
            const accuracyPct =
              stats && stats.shotsFired > 0
                ? Math.round((stats.hits / stats.shotsFired) * 100)
                : 0;
            return (
              <div
                key={player.id}
                className={`flex items-center justify-between ${
                  isCompact ? 'gap-1.5 py-1.5' : 'gap-3 py-2.5'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="w-6 shrink-0 font-mono text-xs font-bold text-[#A8A29E] tabular-nums">
                    #{index + 1}
                  </span>
                  <TankIcon
                    color={displayColor}
                    customization={player.tankCustomization}
                    className="h-5 w-7 shrink-0"
                  />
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
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${TEAM_BADGE_CLASSES[player.team] ?? TEAM_BADGE_CLASSES[0]}`}
                        >
                          {TEAM_NAMES[player.team] ?? 'Red'}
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
                  {formatScoreLabel(score)}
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
