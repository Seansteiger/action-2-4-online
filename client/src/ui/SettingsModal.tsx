import { useEffect } from 'react';
import type { PlayerInfo } from '@action24/shared';
import { isFullscreenSupported, toggleFullscreen, useIsFullscreen } from '../utils/displayMode';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  muted: boolean;
  onToggleMute: () => void;
  showTouchControls: boolean;
  onToggleTouchControls: () => void;
  onOpenCustomizeControls: () => void;
  showControlsOption?: boolean;
  isHost?: boolean;
  players?: ReadonlyArray<PlayerInfo>;
  localPlayerId?: string | null;
  onKickPlayer?: (playerId: string) => void;
  voiceJoined?: boolean;
  onLeaveVoice?: () => void;
}

export function SettingsModal({
  open,
  onClose,
  muted,
  onToggleMute,
  showTouchControls,
  onToggleTouchControls,
  onOpenCustomizeControls,
  showControlsOption = true,
  isHost = false,
  players,
  localPlayerId,
  onKickPlayer,
  voiceJoined = false,
  onLeaveVoice,
}: SettingsModalProps): JSX.Element | null {
  const fullscreenActive = useIsFullscreen();
  const canFullscreen = isFullscreenSupported();

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const otherPlayers = players
    ? players.filter((p) => p.id !== localPlayerId)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181715]/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="animate-modal-enter max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5"
      >
        <div className="flex items-center justify-between pb-4">
          <h2
            id="settings-modal-title"
            className="text-lg font-bold text-[#F5F5F4]"
          >
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[12px] bg-[#2C2925] text-lg leading-none text-[#A8A29E] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
          >
            ×
          </button>
        </div>

        <div className="flex flex-col divide-y divide-[#3A3631] border-t border-[#3A3631]">
          <div className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F5F5F4]">
              {muted ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                  className="h-4 w-4 text-[#A8A29E]"
                >
                  <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                  <path d="M22 9l-6 6M16 9l6 6" strokeLinecap="round" />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                  className="h-4 w-4 text-[#D97706]"
                >
                  <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinejoin="round" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
                </svg>
              )}
              <span>Sound</span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={!muted}
              onClick={onToggleMute}
              className={`min-w-[68px] rounded-[12px] px-3.5 py-1.5 text-xs font-bold transition-[transform,background-color] duration-150 active:scale-[0.98] cursor-pointer ${
                !muted
                  ? 'bg-[#D97706] text-[#181715] hover:bg-[#B45309]'
                  : 'bg-[#2C2925] text-[#A8A29E] hover:bg-[#3A3631] hover:text-[#F5F5F4]'
              }`}
            >
              {!muted ? 'On' : 'Off'}
            </button>
          </div>

          {canFullscreen && (
            <div className="flex items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F5F5F4]">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`h-4 w-4 ${fullscreenActive ? 'text-[#D97706]' : 'text-[#A8A29E]'}`}
                >
                  <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                </svg>
                <span>Fullscreen</span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={fullscreenActive}
                onClick={() => void toggleFullscreen()}
                className={`min-w-[68px] rounded-[12px] px-3.5 py-1.5 text-xs font-bold transition-[transform,background-color] duration-150 active:scale-[0.98] cursor-pointer ${
                  fullscreenActive
                    ? 'bg-[#D97706] text-[#181715] hover:bg-[#B45309]'
                    : 'bg-[#2C2925] text-[#A8A29E] hover:bg-[#3A3631] hover:text-[#F5F5F4]'
                }`}
              >
                {fullscreenActive ? 'On' : 'Off'}
              </button>
            </div>
          )}

          {voiceJoined && onLeaveVoice && (
            <div className="flex items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F5F5F4]">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-4 w-4 text-emerald-400"
                >
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
                <span>Voice Chat</span>
              </div>

              <button
                type="button"
                onClick={onLeaveVoice}
                className="rounded-[12px] border border-[#3A3631] bg-[#2C2925] px-3.5 py-1.5 text-xs font-bold text-[#F5F5F4] transition-[transform,background-color,border-color,color] duration-150 hover:border-red-800/60 hover:bg-red-950/55 hover:text-red-200 active:scale-[0.98] cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          )}

          {showControlsOption && (
            <div className="flex flex-col gap-3 py-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#F5F5F4]">
                  Controls &amp; Emotes
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={onOpenCustomizeControls}
                  className="w-full rounded-[12px] bg-[#D97706] px-4 py-2.5 text-sm font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] cursor-pointer"
                >
                  Customize Controls &amp; Emotes
                </button>
                <p className="text-center text-[11px] font-medium text-[#A8A29E]">
                  Analog stick, buttons, D-pad, size, or quick emotes
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-sm font-medium text-[#A8A29E]">
                  Always Show Touch Pads
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showTouchControls}
                  onClick={onToggleTouchControls}
                  className={`min-w-[68px] rounded-[12px] px-3.5 py-1.5 text-xs font-bold transition-[transform,background-color] duration-150 active:scale-[0.98] cursor-pointer ${
                    showTouchControls
                      ? 'bg-[#D97706] text-[#181715] hover:bg-[#B45309]'
                      : 'bg-[#2C2925] text-[#A8A29E] hover:bg-[#3A3631] hover:text-[#F5F5F4]'
                  }`}
                >
                  {showTouchControls ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          )}

          {isHost && onKickPlayer && otherPlayers.length > 0 && (
            <div className="flex flex-col gap-2.5 pt-4">
              <span className="text-sm font-semibold text-[#F5F5F4]">Players</span>
              <div className="divide-y divide-[#3A3631] rounded-[12px] border border-[#3A3631] bg-[#181715]/70 px-3">
                {otherPlayers.map((player) => (
                  <div
                    key={player.id}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: player.color }}
                      />
                      <span className="truncate text-xs font-semibold text-[#F5F5F4]">
                        {player.name}
                      </span>
                      {player.isBot && (
                        <span className="rounded bg-[#2C2925] px-1.5 py-0.5 text-[10px] font-semibold text-[#A8A29E]">
                          Bot
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onKickPlayer(player.id)}
                      className="shrink-0 rounded-[8px] border border-[#3A3631] bg-[#2C2925] px-2.5 py-1 text-[11px] font-semibold text-[#A8A29E] transition-[transform,background-color,border-color,color] duration-150 hover:border-red-800/60 hover:bg-red-950/55 hover:text-red-200 active:scale-[0.98] cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
