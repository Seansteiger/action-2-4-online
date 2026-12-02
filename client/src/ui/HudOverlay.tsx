import { useEffect, useState } from 'react';
import {
  DEFAULT_ROOM_SETTINGS,
  RACE_CONFIG,
  SOCCER_CONFIG,
  TANK_CONFIG,
  TEAM_COLORS,
  type GameSnapshot,
  type RoomState,
  type TankEmoteId,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';
import type { VoiceUiState } from '../network/VoiceChatManager';
import { isFullscreenSupported, toggleFullscreen, useIsFullscreen } from '../utils/displayMode';

export interface HudOverlayProps {
  room: RoomState;
  snapshot: GameSnapshot | null;
  localPlayerId: string | null;
  onOpenSettings: () => void;
  onLeaveRoom?: () => void;
  voiceState?: VoiceUiState;
  onJoinVoice?: () => void;
  onLeaveVoice?: () => void;
  onToggleVoiceMute?: () => void;
  canEmote?: boolean;
  onTriggerEmote?: (emote: TankEmoteId) => void;
}

const EMOTE_OPTIONS: ReadonlyArray<{ id: TankEmoteId; label: string }> = [
  { id: 'spin', label: 'Spin' },
  { id: 'hop', label: 'Hop' },
  { id: 'wave', label: 'Wave' },
  { id: 'salute', label: 'Pop' },
];

function MicIcon({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

function MicOffIcon({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <line x1="2" x2="22" y1="2" y2="22" />
      <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
      <path d="M5 10v2a7 7 0 0 0 12 5" />
      <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
      <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  );
}

function formatRoundsToGo(lap: number, totalLaps: number): string {
  const safeTotal = Math.max(1, totalLaps);
  const clampedLap = Math.min(safeTotal, Math.max(1, lap));
  const remaining = Math.max(1, safeTotal - (clampedLap - 1));
  return remaining === 1 ? 'Final Lap' : `${remaining} Laps Left`;
}

export function HudOverlay({
  room,
  snapshot,
  localPlayerId,
  onOpenSettings,
  onLeaveRoom,
  voiceState,
  onJoinVoice,
  onLeaveVoice,
  onToggleVoiceMute,
  canEmote = false,
  onTriggerEmote,
}: HudOverlayProps): JSX.Element {
  const [soccerHintDismissed, setSoccerHintDismissed] = useState(false);
  const [soccerHintExpired, setSoccerHintExpired] = useState(false);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const fullscreenActive = useIsFullscreen();
  const canFullscreen = isFullscreenSupported();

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

  const localPlayer = sortedPlayers.find((p) => p.id === localPlayerId) ?? null;
  const localCar =
    mode === 'race' && localPlayerId && snapshot
      ? snapshot.entities.find(
          (e) =>
            e.kind === 'car' && (e.ownerId === localPlayerId || e.id === localPlayerId)
        )
      : undefined;
  const localLap =
    localCar?.lap ?? (localPlayerId ? snapshot?.scores[localPlayerId] : undefined) ?? 1;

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

  const isGameOver = phase === 'gameover';
  const interactivePointerClass = isGameOver ? 'pointer-events-none' : 'pointer-events-auto';
  const localSpeaking = Boolean(
    localPlayerId &&
      voiceState?.joined &&
      !voiceState.micMuted &&
      voiceState.speakingIds.includes(localPlayerId)
  );

  useEffect(() => {
    if (!canEmote || isGameOver) {
      setEmoteOpen(false);
    }
  }, [canEmote, isGameOver]);

  return (
    <div
      aria-hidden={isGameOver}
      className={`pointer-events-none fixed inset-0 z-40 flex flex-col justify-between transition-opacity duration-300 ${
        isGameOver ? 'opacity-0' : 'opacity-100'
      }`}
      style={{
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
        paddingLeft: 'max(0.625rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.625rem, env(safe-area-inset-right))',
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Top Bar: Exit (Left) + Score Strip (Center) + Fullscreen & Settings (Right) */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          disabled={isGameOver}
          onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
          className={`${interactivePointerClass} shrink-0 rounded-[10px] border border-white/12 bg-[#181715]/42 px-2.5 py-1 text-xs font-bold text-[#F5F5F4]/90 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer sm:px-3 sm:py-1.5 [@media(max-height:500px)]:py-1`}
        >
          Exit
        </button>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
          {mode === 'tank' && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {sortedPlayers.map((player) => {
                const kills = snapshot?.scores[player.id] ?? player.score ?? 0;
                const isLocal = player.id === localPlayerId;
                const isSpeaking = Boolean(voiceState?.speakingIds.includes(player.id));
                return (
                  <div
                    key={player.id}
                    className={`flex items-center gap-2 rounded-[10px] border bg-[#181715]/40 px-2.5 py-1 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] ${
                      isLocal ? 'border-[#D97706]/55' : 'border-white/12'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: player.color }}
                    />
                    <span className="max-w-[78px] truncate text-xs font-bold text-[#F5F5F4] sm:max-w-[110px]">
                      {player.name}
                    </span>
                    {isSpeaking && (
                      <span
                        aria-label="Speaking"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                      />
                    )}
                    <span className="font-mono text-xs font-bold text-[#A8A29E] tabular-nums">
                      <span className="text-[#F5F5F4]">{kills}</span>/{tankWinScore}
                    </span>
                  </div>
                );
              })}

              {tankTeamMode && (
                <div className="flex items-center gap-2.5 rounded-[10px] border border-white/12 bg-[#181715]/40 px-3 py-1 text-xs font-bold tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: TEAM_COLORS[0] }}
                    />
                    <span className="text-[#F5F5F4]">{snapshot?.teamScores?.[0] ?? 0}</span>
                  </span>
                  <span className="text-[#A8A29E]">–</span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-[#F5F5F4]">{snapshot?.teamScores?.[1] ?? 0}</span>
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: TEAM_COLORS[1] }}
                    />
                  </span>
                </div>
              )}
            </div>
          )}

          {mode === 'soccer' && (
            <>
              <div className="flex items-center gap-3 rounded-[10px] border border-white/12 bg-[#181715]/40 px-3.5 py-1 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: TEAM_COLORS[0] }}
                  />
                  <span className="text-xs font-bold text-[#A8A29E]">Red</span>
                  <span className="font-mono text-base font-bold text-[#F5F5F4] tabular-nums">
                    {snapshot?.teamScores?.[0] ?? 0}
                  </span>
                </div>
                <span className="text-xs font-semibold text-[#A8A29E]">–</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-base font-bold text-[#F5F5F4] tabular-nums">
                    {snapshot?.teamScores?.[1] ?? 0}
                  </span>
                  <span className="text-xs font-bold text-[#A8A29E]">Blue</span>
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: TEAM_COLORS[1] }}
                  />
                </div>
                <span className="border-l border-white/15 pl-2.5 font-mono text-xs font-semibold text-[#A8A29E] tabular-nums">
                  First to {soccerWinScore}
                </span>
              </div>

              {soccerHintVisible && phase !== 'gameover' && (
                <button
                  type="button"
                  onClick={() => setSoccerHintDismissed(true)}
                  className="pointer-events-auto rounded-[10px] border border-white/12 bg-[#181715]/40 px-3 py-1 text-xs font-medium text-[#F5F5F4]/90 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
                >
                  Drag back and release to flick
                </button>
              )}
            </>
          )}

          {mode === 'race' && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {localPlayer && (
                <div className="flex items-center gap-2 rounded-[10px] border border-[#D97706]/55 bg-[#181715]/40 px-3 py-1 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: localPlayer.color }}
                  />
                  <span className="text-xs font-bold text-[#F5F5F4] tabular-nums">
                    {formatRoundsToGo(localLap, raceTotalLaps)}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {raceStandings.map(({ player, lap }, idx) => {
                  const isLocal = player.id === localPlayerId;
                  const isSpeaking = Boolean(voiceState?.speakingIds.includes(player.id));
                  return (
                    <div
                      key={player.id}
                      className={`flex items-center gap-1.5 rounded-[10px] border bg-[#181715]/40 px-2.5 py-1 [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] ${
                        isLocal ? 'border-[#D97706]/55' : 'border-white/12'
                      }`}
                    >
                      <span className="font-mono text-[11px] font-bold text-[#A8A29E] tabular-nums">
                        #{idx + 1}
                      </span>
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: player.color }}
                      />
                      <span className="max-w-[70px] truncate text-xs font-semibold text-[#F5F5F4]">
                        {player.name}
                      </span>
                      {isSpeaking && (
                        <span
                          aria-label="Speaking"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                        />
                      )}
                      <span className="font-mono text-[11px] font-bold text-[#D97706] tabular-nums">
                        {lap}/{raceTotalLaps}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5">
          {canEmote && (
            <button
              type="button"
              disabled={isGameOver}
              aria-expanded={emoteOpen}
              aria-label="Emotes"
              title="Emotes"
              onClick={() => setEmoteOpen((prev) => !prev)}
              className={`${interactivePointerClass} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.98] cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7 ${
                emoteOpen
                  ? 'border-[#D97706]/80 bg-[#181715]/78 text-[#F5F5F4]'
                  : 'border-white/12 bg-[#181715]/42 text-[#F5F5F4]/90 hover:bg-[#181715]/78 hover:text-[#F5F5F4]'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="h-4 w-4"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8" />
                <line x1="9" x2="9.01" y1="9.5" y2="9.5" />
                <line x1="15" x2="15.01" y1="9.5" y2="9.5" />
              </svg>
            </button>
          )}

          {voiceState?.supported && (
            !voiceState.joined ? (
              <button
                type="button"
                disabled={isGameOver || voiceState.connecting}
                onClick={onJoinVoice}
                aria-label="Join voice chat"
                title={voiceState.connecting ? 'Joining voice' : 'Join voice'}
                className={`${interactivePointerClass} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-white/12 bg-[#181715]/42 text-[#F5F5F4]/90 transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7`}
              >
                <MicIcon className="h-4 w-4" />
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isGameOver}
                  onClick={onToggleVoiceMute}
                  aria-label={voiceState.micMuted ? 'Unmute microphone' : 'Mute microphone'}
                  title={voiceState.micMuted ? 'Unmute mic' : 'Mute mic'}
                  className={`${interactivePointerClass} relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.98] cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7 ${
                    voiceState.micMuted
                      ? 'border-red-800/70 bg-red-950/60 text-red-200 hover:bg-red-900/70'
                      : 'border-white/12 bg-[#181715]/42 text-[#F5F5F4]/90 hover:bg-[#181715]/78 hover:text-[#F5F5F4]'
                  }`}
                >
                  {voiceState.micMuted ? (
                    <MicOffIcon className="h-4 w-4" />
                  ) : (
                    <MicIcon className="h-4 w-4" />
                  )}
                  {localSpeaking && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500"
                    />
                  )}
                </button>
                <button
                  type="button"
                  disabled={isGameOver}
                  onClick={onLeaveVoice}
                  aria-label="Leave voice chat"
                  title="Leave voice"
                  className={`${interactivePointerClass} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-white/12 bg-[#181715]/42 text-[#A8A29E] transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-3.5 w-3.5"
                  >
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              </div>
            )
          )}

          {canFullscreen && (
            <button
              type="button"
              disabled={isGameOver}
              onClick={() => void toggleFullscreen()}
              aria-label={fullscreenActive ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={fullscreenActive ? 'Exit fullscreen' : 'Enter fullscreen'}
              className={`${interactivePointerClass} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-white/12 bg-[#181715]/42 text-[#F5F5F4]/90 transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7`}
            >
              {fullscreenActive ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-4 w-4"
                >
                  <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-4 w-4"
                >
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                </svg>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={isGameOver}
            onClick={onOpenSettings}
            aria-label="Settings"
            className={`${interactivePointerClass} inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-white/12 bg-[#181715]/42 text-[#F5F5F4]/90 transition-[transform,background-color,color] duration-150 hover:bg-[#181715]/78 hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer sm:h-8 sm:w-8 [@media(max-height:500px)]:h-7 [@media(max-height:500px)]:w-7`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
              className="h-4 w-4"
            >
              <circle cx="12" cy="12" r="3" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {emoteOpen && canEmote && !isGameOver && (
            <div
              role="menu"
              aria-label="Emotes"
              className={`${interactivePointerClass} animate-modal-enter absolute right-0 top-9 z-50 flex items-center gap-1 rounded-[12px] border border-[#3A3631]/80 bg-[#181715]/82 p-1 backdrop-blur-[2px] sm:top-10`}
            >
              {EMOTE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onTriggerEmote?.(opt.id);
                    setEmoteOpen(false);
                  }}
                  className="cursor-pointer rounded-[8px] px-2.5 py-1 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center Overlays: Countdown & Round Banner */}
      {countdownDisplay !== null && (
        <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center">
          <div
            key={countdownDisplay}
            className="animate-countdown-pop flex flex-col items-center rounded-[16px] border border-[#3A3631] bg-[#181715]/90 px-8 py-4 text-center"
          >
            {countdownDisplay !== 'GO!' && (
              <span className="text-xs font-bold tracking-widest text-[#A8A29E] uppercase">
                Get Ready
              </span>
            )}
            <span
              className={`select-none font-black tracking-tight tabular-nums ${
                countdownDisplay === 'GO!'
                  ? 'text-6xl text-[#D97706] sm:text-7xl'
                  : 'mt-1 text-7xl text-[#F5F5F4] sm:text-8xl'
              }`}
            >
              {countdownDisplay}
            </span>
          </div>
        </div>
      )}

      {countdownDisplay === null && snapshot?.roundBanner && phase !== 'gameover' && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center px-4">
          <div
            key={snapshot.roundBanner}
            className="animate-banner-pop rounded-[16px] border border-[#3A3631] bg-[#181715]/90 px-6 py-3.5 text-center"
          >
            <div className="text-xl font-bold tracking-tight text-[#F5F5F4] sm:text-3xl">
              {snapshot.roundBanner}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
