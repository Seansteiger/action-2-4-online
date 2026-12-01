import { useEffect, useState } from 'react';
import {
  DEFAULT_ROOM_SETTINGS,
  RACE_CONFIG,
  RACE_HANDLING_CONFIG,
  SOCCER_CONFIG,
  TANK_CONFIG,
  TEAM_COLORS,
  type GameSnapshot,
  type RoomState,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';

export interface HudOverlayProps {
  room: RoomState;
  snapshot: GameSnapshot | null;
  localPlayerId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  showTouchControls: boolean;
  onToggleTouchControls: () => void;
  isCustomizingControls: boolean;
  onToggleCustomizeControls: () => void;
  onLeaveRoom?: () => void;
}

function formatRoundsToGo(lap: number, totalLaps: number): string {
  const safeTotal = Math.max(1, totalLaps);
  const clampedLap = Math.min(safeTotal, Math.max(1, lap));
  const remaining = Math.max(1, safeTotal - (clampedLap - 1));
  return remaining === 1 ? 'Final Round!' : `${remaining} Rounds to go`;
}

export function HudOverlay({
  room,
  snapshot,
  localPlayerId,
  muted,
  onToggleMute,
  showTouchControls,
  onToggleTouchControls,
  isCustomizingControls,
  onToggleCustomizeControls,
  onLeaveRoom,
}: HudOverlayProps): JSX.Element {
  const [hintDismissed, setHintDismissed] = useState(false);
  const [soccerHintDismissed, setSoccerHintDismissed] = useState(false);
  const [soccerHintExpired, setSoccerHintExpired] = useState(false);

  const settings = room.settings ?? DEFAULT_ROOM_SETTINGS;
  const mode = snapshot?.mode ?? room.mode;
  const phase = snapshot?.phase ?? room.phase;
  const sortedPlayers = [...room.players].sort((a, b) => a.slot - b.slot);

  useEffect(() => {
    if (mode !== 'soccer') {
      setSoccerHintDismissed(false);
      setSoccerHintExpired(false);
      return;
    }
    setSoccerHintExpired(false);
    if (phase !== 'playing') {
      return;
    }
    const timer = window.setTimeout(() => {
      setSoccerHintExpired(true);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [mode, phase, room.code]);

  const soccerHintVisible = mode === 'soccer' && !soccerHintDismissed && !soccerHintExpired;

  const tankWinScore =
    snapshot?.winScore ?? settings.tankWinScore ?? TANK_CONFIG.defaultWinScore;
  const tankTeamMode = snapshot?.teamMode ?? settings.tankTeamMode;
  const soccerWinScore =
    snapshot?.winScore ?? settings.soccerWinScore ?? SOCCER_CONFIG.defaultWinScore;
  const raceTotalLaps =
    snapshot?.totalLaps ?? settings.raceTotalLaps ?? RACE_CONFIG.totalLaps;
  const raceHandling = snapshot?.raceHandling ?? settings.raceHandling ?? 'formula';

  const localPlayer = sortedPlayers.find((p) => p.id === localPlayerId) ?? null;
  const localCar =
    mode === 'race' && localPlayerId && snapshot
      ? snapshot.entities.find(
          (e) =>
            e.kind === 'car' && (e.ownerId === localPlayerId || e.id === localPlayerId)
        )
      : undefined;
  const localLap = localCar?.lap ?? (localPlayerId ? snapshot?.scores[localPlayerId] : undefined) ?? 1;

  const raceStandings =
    mode === 'race'
      ? [...sortedPlayers]
          .map((player) => {
            const car = snapshot?.entities.find(
              (e) => e.kind === 'car' && (e.ownerId === player.id || e.id === player.id)
            );
            const rawLap = car?.lap ?? snapshot?.scores[player.id] ?? 1;
            const lap = Math.min(raceTotalLaps, Math.max(1, rawLap));
            const score = snapshot?.scores[player.id] ?? player.score ?? 0;
            return { player, lap, score };
          })
          .sort((a, b) => b.lap - a.lap || b.score - a.score || a.player.slot - b.player.slot)
      : [];

  const countdownDisplay =
    snapshot?.phase === 'countdown'
      ? snapshot.countdownSec > 0
        ? String(Math.ceil(snapshot.countdownSec))
        : 'GO!'
      : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-2.5 sm:p-4">
      {/* Top Overlay */}
      <div className="flex flex-col items-center gap-2">
        {mode === 'tank' && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {sortedPlayers.map((player) => {
              const kills = snapshot?.scores[player.id] ?? player.score ?? 0;
              return (
                <div
                  key={player.id}
                  style={{ borderColor: player.color }}
                  className="flex items-center gap-2.5 rounded-xl border-2 bg-black/65 px-3 py-1.5 backdrop-blur-sm shadow-md"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: player.color }}
                  />
                  <span className="max-w-[96px] truncate text-xs font-extrabold text-white sm:max-w-[130px]">
                    {player.name}
                  </span>
                  <span className="font-mono text-xs font-black text-stone-100 tabular-nums">
                    {kills} of {tankWinScore}
                  </span>
                </div>
              );
            })}

            {tankTeamMode && (
              <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-black/65 px-3.5 py-1.5 backdrop-blur-sm shadow-md">
                <span className="flex items-center gap-1.5 text-xs font-black tabular-nums">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: TEAM_COLORS[0] }}
                  />
                  <span className="text-red-400">Red</span>
                  <span className="text-white">{snapshot?.teamScores?.[0] ?? 0}</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs font-black tabular-nums">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: TEAM_COLORS[1] }}
                  />
                  <span className="text-blue-400">Blue</span>
                  <span className="text-white">{snapshot?.teamScores?.[1] ?? 0}</span>
                </span>
              </div>
            )}
          </div>
        )}

        {mode === 'soccer' && (
          <>
            <div className="flex items-center gap-3.5 rounded-xl border border-white/15 bg-black/65 px-4 py-1.5 backdrop-blur-sm shadow-md">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: TEAM_COLORS[0] }}
                />
                <span className="text-xs font-black tracking-wide text-red-400 uppercase">
                  Red
                </span>
                <span className="font-mono text-lg font-black text-white tabular-nums">
                  {snapshot?.teamScores?.[0] ?? 0}
                </span>
              </div>
              <span className="text-xs font-bold text-stone-400">vs</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-lg font-black text-white tabular-nums">
                  {snapshot?.teamScores?.[1] ?? 0}
                </span>
                <span className="text-xs font-black tracking-wide text-blue-400 uppercase">
                  Blue
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: TEAM_COLORS[1] }}
                />
              </div>
              <div className="border-l border-white/15 pl-3 text-xs font-bold text-stone-300 tabular-nums">
                Scorelimit {soccerWinScore}
              </div>
            </div>

            {soccerHintVisible && phase !== 'gameover' && (
              <button
                type="button"
                onClick={() => setSoccerHintDismissed(true)}
                className="pointer-events-auto rounded-lg border border-white/15 bg-black/65 px-3 py-1 text-xs font-bold text-stone-200 transition-opacity hover:bg-black/80 cursor-pointer"
              >
                Drag back &amp; release to flick!
              </button>
            )}
          </>
        )}

        {mode === 'race' && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {localPlayer && (
              <div
                style={{ borderColor: localPlayer.color }}
                className="flex items-center gap-2.5 rounded-xl border-2 bg-black/65 px-3.5 py-1.5 backdrop-blur-sm shadow-md"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: localPlayer.color }}
                />
                <span className="text-xs font-black tracking-wide text-white tabular-nums sm:text-sm">
                  {formatRoundsToGo(localLap, raceTotalLaps)}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {raceStandings.map(({ player, lap }, idx) => (
                <div
                  key={player.id}
                  className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/65 px-2.5 py-1.5 backdrop-blur-sm"
                >
                  <span className="font-mono text-[11px] font-black text-stone-400 tabular-nums">
                    #{idx + 1}
                  </span>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: player.color }}
                  />
                  <span className="max-w-[72px] truncate text-xs font-bold text-white">
                    {player.name}
                  </span>
                  <span className="font-mono text-[11px] font-black text-amber-300 tabular-nums">
                    {lap}/{raceTotalLaps}
                  </span>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-white/15 bg-black/65 px-3 py-1.5 text-xs font-bold text-stone-200 backdrop-blur-sm">
              {RACE_HANDLING_CONFIG[raceHandling]?.label ?? 'Arcade'}
            </div>
          </div>
        )}
      </div>

      {/* Center Overlays: Countdown & Round Banner */}
      {countdownDisplay !== null && (
        <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center gap-2">
          <div className="rounded-xl border border-white/15 bg-black/65 px-4 py-1.5 text-xs font-black tracking-[0.22em] text-stone-100 uppercase backdrop-blur-sm sm:text-sm">
            TOUCH READY!
          </div>
          <div
            key={countdownDisplay}
            className={`animate-countdown-pop select-none font-black tracking-tight drop-shadow-[0_6px_24px_rgba(0,0,0,0.9)] tabular-nums ${
              countdownDisplay === 'GO!'
                ? 'text-7xl text-emerald-400 sm:text-9xl'
                : 'text-8xl text-amber-300 sm:text-[10rem]'
            }`}
          >
            {countdownDisplay}
          </div>
        </div>
      )}

      {countdownDisplay === null && snapshot?.roundBanner && phase !== 'gameover' && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center px-4">
          <div
            key={snapshot.roundBanner}
            className="animate-banner-pop flex flex-col items-center rounded-xl border border-white/15 bg-black/65 px-7 py-4 text-center backdrop-blur-sm shadow-2xl"
          >
            <div className="text-2xl font-black italic tracking-wide text-white uppercase drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)] sm:text-4xl">
              {snapshot.roundBanner}
            </div>
            <div className="mt-2.5 h-px w-52 bg-white/75 sm:w-72" />
          </div>
        </div>
      )}

      {/* Bottom Controls & Narrow Portrait Hint */}
      <div className="flex flex-col items-center gap-2">
        {!hintDismissed && (
          <div className="portrait-narrow-only pointer-events-auto mx-auto w-full max-w-sm items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-black/80 px-3.5 py-2 text-xs font-semibold text-stone-200 shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-2">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="h-4 w-4 shrink-0 text-amber-400"
              >
                <rect x="3" y="7" width="14" height="10" rx="2" />
                <path d="M19 10v4" strokeLinecap="round" />
              </svg>
              <span>Rotate to landscape for a wider arena view</span>
            </div>
            <button
              type="button"
              onClick={() => setHintDismissed(true)}
              aria-label="Dismiss landscape hint"
              className="rounded-md px-2 py-0.5 text-xs font-bold text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/65 px-2.5 py-1.5 backdrop-blur-sm shadow-lg">
          <button
            type="button"
            onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
            className="rounded-lg px-3 py-1 text-xs font-black tracking-wide text-white transition-[transform,background-color] duration-150 hover:bg-red-600/80 active:scale-[0.98] cursor-pointer"
          >
            Exit &lt;&lt;&lt;&lt;
          </button>

          <span className="h-4 w-px bg-white/15" />

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-[transform,background-color,color] duration-150 active:scale-[0.98] cursor-pointer ${
              muted
                ? 'bg-red-600/35 text-red-200 hover:bg-red-600/50'
                : 'text-stone-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            {muted ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3.5 w-3.5">
                <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                <path d="M22 9l-6 6M16 9l6 6" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3.5 w-3.5">
                <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
              </svg>
            )}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound'}</span>
          </button>

          {mode !== 'soccer' && (
            <>
              <span className="h-4 w-px bg-white/15" />
              <button
                type="button"
                onClick={onToggleTouchControls}
                aria-pressed={showTouchControls}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-[transform,background-color,color] duration-150 active:scale-[0.98] cursor-pointer ${
                  showTouchControls
                    ? 'bg-amber-500/25 text-amber-300'
                    : 'text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                Touch Pad
              </button>
              <span className="h-4 w-px bg-white/15" />
              <button
                type="button"
                onClick={onToggleCustomizeControls}
                aria-pressed={isCustomizingControls}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition-[transform,background-color,color] duration-150 active:scale-[0.98] cursor-pointer ${
                  isCustomizingControls
                    ? 'bg-amber-500 text-stone-950 shadow-sm'
                    : 'text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M4 7h10M18 7h2M4 17h4M12 17h8" strokeLinecap="round" />
                  <circle cx="16" cy="7" r="2" />
                  <circle cx="10" cy="17" r="2" />
                </svg>
                <span>Customize</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
