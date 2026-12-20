import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ALL_TANK_MAP_IDS,
  DEFAULT_ROOM_SETTINGS,
  DEFAULT_TANK_CUSTOMIZATION,
  getMaxPlayersForMode,
  MIN_PLAYERS,
  PLAYER_COLOR_NAMES,
  PLAYER_COLORS,
  sanitizeTankCustomization,
  TANK_DEFAULT_SPEED,
  TANK_DRIFT_CONFIG,
  TANK_MAPS,
  TANK_MAX_STAGE_QUEUE,
  TANK_SPEED_OPTIONS,
  TEAM_COLORS,
  TEAM_NAMES,
  type ChatMessage,
  type GameModeId,
  type PlayerSlot,
  type RoomState,
  type TankCustomization,
  type TankDriftPreset,
  type TankMapId,
  type TankStageMode,
  type TankTeamFormat,
  type TeamId,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';
import type { VoiceUiState } from '../network/VoiceChatManager';
import {
  getTankBuildSummary,
  TANK_ACCENT_LABELS,
  TankCustomizerModal,
} from './TankCustomizerModal';
import { TankIcon } from './TankIcon';

export interface LobbyScreenProps {
  room: RoomState | null;
  localPlayerId: string | null;
  connected: boolean;
  pingMs?: number | null;
  error: string | null;
  onClearError: () => void;
  onOpenSettings: () => void;
  onOpenCustomizeControls?: () => void;
  onLeaveRoom?: () => void;
  voiceState?: VoiceUiState;
  onToggleMic?: () => void;
  onClearVoiceError?: () => void;
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
  canInstallApp?: boolean;
  isIosSafari?: boolean;
  isStandalone?: boolean;
  onInstallApp?: () => void;
}

const NAME_STORAGE_KEY = 'action24_player_name';
const COLOR_STORAGE_KEY = 'action24_player_color';
const TANK_CUSTOM_STORAGE_KEY = 'action24_tank_customization_v1';
const TANK_RELOAD_OPTIONS: ReadonlyArray<{ value: 2000 | 4000 | 5000; label: string }> = [
  { value: 2000, label: '2.0s Fast' },
  { value: 4000, label: '4.0s Classic' },
  { value: 5000, label: '5.0s Slow' },
];
const TANK_DRIFT_IDS: readonly TankDriftPreset[] = ['tight', 'classic', 'drift'];
const SCORE_LIMIT_OPTIONS: readonly number[] = [5, 7];
const TANK_SPEED_PILL_OPTIONS = TANK_SPEED_OPTIONS.map((v) => ({
  value: v,
  label: `${v.toFixed(v % 1 === 0 ? 1 : (v * 4) % 2 === 0 ? 1 : 2)}x`,
}));

const TEAM_BADGE_CLASSES: Record<TeamId, string> = {
  0: 'bg-red-500/15 border-red-400/35 text-red-200',
  1: 'bg-blue-500/15 border-blue-400/35 text-blue-200',
  2: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200',
};

const TEAM_PILL_ACTIVE_CLASSES: Record<TeamId, string> = {
  0: 'bg-red-500/25 border-red-400/50 text-red-100',
  1: 'bg-blue-500/25 border-blue-400/50 text-blue-100',
  2: 'bg-emerald-500/25 border-emerald-400/50 text-emerald-100',
};

const TEAM_SHORT_LABELS: Record<TeamId, string> = {
  0: 'R',
  1: 'B',
  2: 'G',
};

function getInitialName(): string {
  try {
    const saved = window.localStorage.getItem(NAME_STORAGE_KEY);
    if (saved && saved.trim().length > 0) {
      return saved.trim().slice(0, 16);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'Player';
}

function getInitialColor(): string {
  try {
    const saved = window.localStorage.getItem(COLOR_STORAGE_KEY);
    if (saved && (PLAYER_COLORS as readonly string[]).includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return PLAYER_COLORS[0];
}

function getInitialTankCustomization(): TankCustomization {
  try {
    const saved = window.localStorage.getItem(TANK_CUSTOM_STORAGE_KEY);
    if (saved) {
      return sanitizeTankCustomization(JSON.parse(saved));
    }
  } catch {
    // Ignore storage errors or malformed JSON
  }
  return { ...DEFAULT_TANK_CUSTOMIZATION };
}

function buildVariedStageQueue(count: number): TankMapId[] {
  const targetCount = Math.max(1, Math.min(TANK_MAX_STAGE_QUEUE, Math.floor(count)));
  const queue: TankMapId[] = [];
  while (queue.length < targetCount) {
    const batch = [...ALL_TANK_MAP_IDS];
    for (let i = batch.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [batch[i], batch[j]] = [batch[j], batch[i]];
    }
    if (queue.length > 0 && batch.length > 1 && batch[0] === queue[queue.length - 1]) {
      [batch[0], batch[1]] = [batch[1], batch[0]];
    }
    for (const mapId of batch) {
      queue.push(mapId);
      if (queue.length >= targetCount) {
        break;
      }
    }
  }
  return queue;
}

function getInitialRoomCode(): string {
  try {
    const param = new URLSearchParams(window.location.search).get('room') ?? '';
    return param.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  } catch {
    return '';
  }
}

function sanitizeName(raw: string): string {
  const trimmed = raw.trim().slice(0, 16);
  return trimmed.length > 0 ? trimmed : 'Player';
}

function ActionEmblem({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="4" y="4" width="112" height="112" rx="24" fill="#22201D" stroke="#3A3631" strokeWidth="2.5" />
      <rect x="12" y="12" width="96" height="96" rx="18" fill="#181715" stroke="#2C2925" strokeWidth="1.5" />

      {/* Subtle tactical crosshair hairlines */}
      <line x1="60" y1="18" x2="60" y2="30" stroke="#3A3631" strokeWidth="2" strokeLinecap="round" />
      <line x1="60" y1="90" x2="60" y2="102" stroke="#3A3631" strokeWidth="2" strokeLinecap="round" />
      <line x1="18" y1="60" x2="30" y2="60" stroke="#3A3631" strokeWidth="2" strokeLinecap="round" />
      <line x1="90" y1="60" x2="102" y2="60" stroke="#3A3631" strokeWidth="2" strokeLinecap="round" />

      {/* Angled top-down Tank silhouette */}
      <g transform="translate(56 62) rotate(-28)">
        {/* Left & Right Treads */}
        <rect x="-28" y="-23" width="56" height="9" rx="3" fill="#2C2925" stroke="#3A3631" strokeWidth="1.5" />
        <rect x="-28" y="14" width="56" height="9" rx="3" fill="#2C2925" stroke="#3A3631" strokeWidth="1.5" />
        {/* Tread cleats */}
        <line x1="-18" y1="-23" x2="-18" y2="-14" stroke="#181715" strokeWidth="2" />
        <line x1="-6" y1="-23" x2="-6" y2="-14" stroke="#181715" strokeWidth="2" />
        <line x1="6" y1="-23" x2="6" y2="-14" stroke="#181715" strokeWidth="2" />
        <line x1="18" y1="-23" x2="18" y2="-14" stroke="#181715" strokeWidth="2" />
        <line x1="-18" y1="14" x2="-18" y2="23" stroke="#181715" strokeWidth="2" />
        <line x1="-6" y1="14" x2="-6" y2="23" stroke="#181715" strokeWidth="2" />
        <line x1="6" y1="14" x2="6" y2="23" stroke="#181715" strokeWidth="2" />
        <line x1="18" y1="14" x2="18" y2="23" stroke="#181715" strokeWidth="2" />

        {/* Armored Hull */}
        <rect x="-24" y="-16" width="48" height="32" rx="6" fill="#292524" stroke="#575049" strokeWidth="2" />
        <rect x="-18" y="-10" width="32" height="20" rx="3" fill="#1E1C1A" />

        {/* Amber Gun Barrel & Muzzle */}
        <rect x="6" y="-4" width="34" height="8" rx="2.5" fill="#D97706" stroke="#181715" strokeWidth="1.5" />
        <rect x="35" y="-5" width="7" height="10" rx="2" fill="#F59E0B" stroke="#181715" strokeWidth="1.5" />

        {/* Turret Dome */}
        <circle cx="-2" cy="0" r="13.5" fill="#D97706" stroke="#181715" strokeWidth="2" />
        <circle cx="-4" cy="0" r="6" fill="#B45309" stroke="#181715" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

function ControlsIcon({ className }: { className?: string }): JSX.Element {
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
      <rect x="2" y="6" width="20" height="12" rx="4" />
      <path d="M6 12h4M8 10v4" />
      <circle cx="15.5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="13" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function InstallIcon({ className }: { className?: string }): JSX.Element {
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
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

function SettingsIcon({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="3" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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

function LockIcon({ className }: { className?: string }): JSX.Element {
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
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function UnlockIcon({ className }: { className?: string }): JSX.Element {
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
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 9.9-1" />
    </svg>
  );
}

function getLobbyPingStyle(pingMs: number | null): {
  dotClass: string;
  textClass: string;
  title: string;
} {
  if (pingMs === null) {
    return {
      dotClass: 'bg-red-500',
      textClass: 'text-red-400',
      title: 'Poor or no connection',
    };
  }
  if (pingMs < 80) {
    return {
      dotClass: 'bg-emerald-400',
      textClass: 'text-emerald-300',
      title: `Excellent connection (${pingMs} ms)`,
    };
  }
  if (pingMs <= 160) {
    return {
      dotClass: 'bg-amber-400',
      textClass: 'text-amber-300',
      title: `Good connection (${pingMs} ms)`,
    };
  }
  return {
    dotClass: 'bg-red-500',
    textClass: 'text-red-400',
    title: `Poor connection (${pingMs} ms)`,
  };
}

function ConnectionStatus({
  connected,
  pingMs = null,
}: {
  connected: boolean;
  pingMs?: number | null;
}): JSX.Element {
  const showPing = connected && pingMs !== null;
  const pingStyle = showPing ? getLobbyPingStyle(pingMs) : null;

  return (
    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#A8A29E]">
      <span className="inline-flex items-center gap-2">
        <span
          className={`h-2 w-2 rounded-full ${
            connected ? 'bg-emerald-500' : 'bg-[#D97706]'
          }`}
        />
        <span>{connected ? 'Online' : 'Connecting'}</span>
      </span>
      {showPing && pingStyle && (
        <span
          title={pingStyle.title}
          className={`inline-flex items-center gap-1.5 border-l border-[#3A3631] pl-2 font-semibold tabular-nums ${pingStyle.textClass}`}
        >
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pingStyle.dotClass}`} />
          <span>{pingMs} ms</span>
        </span>
      )}
    </div>
  );
}

function ErrorBanner({
  error,
  onClearError,
}: {
  error: string | null;
  onClearError: () => void;
}): JSX.Element | null {
  if (!error) {
    return null;
  }

  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-[16px] border border-red-700/60 bg-red-950/70 px-3.5 py-2.5 text-sm font-medium text-red-100"
    >
      <span>{error}</span>
      <button
        type="button"
        onClick={onClearError}
        aria-label="Dismiss error"
        className="shrink-0 rounded-[8px] px-2.5 py-1 text-xs font-semibold text-red-200 transition-[transform,background-color] duration-150 hover:bg-red-900/60 hover:text-white active:scale-[0.98] cursor-pointer"
      >
        Dismiss
      </button>
    </div>
  );
}

interface SettingOption<T extends string | number | boolean> {
  value: T;
  label: string;
}

function SettingPillGroup<T extends string | number | boolean>({
  label,
  options,
  selectedValue,
  isHost,
  onSelect,
  compact = false,
}: {
  label: string;
  options: ReadonlyArray<SettingOption<T>>;
  selectedValue: T;
  isHost: boolean;
  onSelect: (value: T) => void;
  compact?: boolean;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-[#A8A29E]">{label}</span>
      <div
        className={`flex flex-wrap ${
          compact
            ? 'max-h-28 gap-1 overflow-y-auto pr-0.5 sm:max-h-none sm:gap-1.5 sm:overflow-visible [@media(max-height:500px)]:max-h-20 [@media(max-height:500px)]:overflow-y-auto'
            : 'gap-1.5'
        }`}
      >
        {options.map((opt) => {
          const active = opt.value === selectedValue;
          return (
            <button
              key={String(opt.value)}
              type="button"
              disabled={!isHost}
              onClick={() => {
                if (isHost && !active) {
                  onSelect(opt.value);
                }
              }}
              className={`rounded-[8px] border font-semibold transition-[transform,background-color,border-color,color] duration-150 ${
                compact
                  ? 'px-2 py-0.5 text-[11px] sm:px-2.5 sm:py-1 sm:text-xs'
                  : 'px-2.5 py-1 text-xs'
              } ${
                active
                  ? 'border-[#D97706] bg-[#2C2925] text-[#F5F5F4]'
                  : 'border-[#3A3631] bg-[#181715] text-[#A8A29E]'
              } ${
                isHost
                  ? 'cursor-pointer hover:border-[#575049] hover:text-[#F5F5F4] active:scale-[0.98]'
                  : 'cursor-default opacity-90'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YourTankCard({
  color,
  customization,
  takenColors,
  colorLockedReason,
  disabled = false,
  onSelectColor,
  onOpenCustomizer,
  onOpenControlsCustomizer,
}: {
  color: string;
  customization: TankCustomization;
  takenColors?: ReadonlySet<string>;
  colorLockedReason?: string;
  disabled?: boolean;
  onSelectColor: (hex: string) => void;
  onOpenCustomizer: () => void;
  onOpenControlsCustomizer?: () => void;
}): JSX.Element {
  const colorLocked = Boolean(colorLockedReason);
  const colorName = colorLocked ? 'Team Color' : (PLAYER_COLOR_NAMES[color] ?? color);
  const buildSummary = getTankBuildSummary(customization);
  const accentTag =
    customization.accent !== 'match'
      ? ` · ${TANK_ACCENT_LABELS[customization.accent] ?? customization.accent} Trim`
      : '';
  const quickSwatches = PLAYER_COLORS.slice(0, 8);
  const extraColorCount = Math.max(0, PLAYER_COLORS.length - quickSwatches.length);

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-[#3A3631] bg-[#181715]/85 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#A8A29E]">Your Tank</span>
        {!onOpenControlsCustomizer && (
          <button
            type="button"
            onClick={onOpenCustomizer}
            className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#D97706]/60 bg-[#D97706]/15 px-2.5 py-1 text-xs font-bold text-[#F59E0B] transition-[transform,background-color,border-color,color] duration-150 hover:border-[#D97706] hover:bg-[#D97706] hover:text-[#181715] active:scale-[0.97] cursor-pointer"
          >
            <span>Customize Tank</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-[10px] border border-[#3A3631] bg-[#22201D]">
          <TankIcon
            color={color}
            customization={customization}
            className="h-9 w-14 drop-shadow"
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
              style={{ backgroundColor: color }}
            />
            <span className="truncate text-sm font-bold text-[#F5F5F4]">
              {colorName}
            </span>
          </div>
          <span className="truncate text-[11px] font-medium text-[#A8A29E]">
            {buildSummary}
            {accentTag}
          </span>
        </div>
      </div>

      {!colorLocked ? (
        <div
          role="radiogroup"
          aria-label="Quick color select"
          className="flex flex-wrap items-center gap-1.5 pt-0.5"
        >
          {quickSwatches.map((hex) => {
            const isSelected = hex === color;
            const isTaken = Boolean(takenColors?.has(hex));
            const isDisabled = disabled || isTaken;
            const swatchName = PLAYER_COLOR_NAMES[hex] ?? hex;

            return (
              <button
                key={hex}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={isTaken ? `${swatchName} (Taken)` : swatchName}
                title={isTaken ? `${swatchName} (Taken)` : swatchName}
                disabled={isDisabled}
                onClick={() => {
                  if (!isDisabled) {
                    onSelectColor(hex);
                  }
                }}
                className={`relative flex h-6 w-6 items-center justify-center rounded-full border transition-[transform,box-shadow,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F5F4] ${
                  isSelected
                    ? 'border-[#F5F5F4] ring-2 ring-[#F5F5F4]/80 ring-offset-1 ring-offset-[#181715]'
                    : 'border-black/40'
                } ${
                  isTaken
                    ? 'cursor-not-allowed opacity-25'
                    : disabled
                      ? 'cursor-not-allowed opacity-50'
                      : 'cursor-pointer hover:scale-110 active:scale-95'
                }`}
                style={{ backgroundColor: hex }}
              >
                {isSelected && (
                  <svg
                    viewBox="0 0 12 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-3 w-3 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                  >
                    <path d="M2.5 6.5 4.8 8.8 9.5 3.5" />
                  </svg>
                )}
              </button>
            );
          })}

          {extraColorCount > 0 && (
            <button
              type="button"
              onClick={onOpenCustomizer}
              title="Browse all 20 colors & parts"
              className="inline-flex h-6 items-center rounded-full border border-[#3A3631] bg-[#22201D] px-2 text-[11px] font-bold text-[#A8A29E] transition-[background-color,border-color,color] duration-150 hover:border-[#575049] hover:bg-[#2C2925] hover:text-[#F5F5F4] cursor-pointer"
            >
              +{extraColorCount}
            </button>
          )}
        </div>
      ) : (
        <p className="text-[11px] font-medium text-amber-300/90">
          {colorLockedReason}
        </p>
      )}

      {onOpenControlsCustomizer && (
        <div className="grid grid-cols-2 gap-2 border-t border-[#3A3631]/80 pt-2.5">
          <button
            type="button"
            onClick={onOpenCustomizer}
            className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#D97706]/60 bg-[#D97706]/15 px-2.5 py-2 text-xs font-bold text-[#F59E0B] transition-[transform,background-color,border-color,color] duration-150 hover:border-[#D97706] hover:bg-[#D97706] hover:text-[#181715] active:scale-[0.97] cursor-pointer"
          >
            <span>Customize Tank</span>
          </button>
          <button
            type="button"
            onClick={onOpenControlsCustomizer}
            className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#3A3631] bg-[#22201D] px-2.5 py-2 text-xs font-bold text-[#F5F5F4] transition-[transform,background-color,border-color,color] duration-150 hover:border-[#D97706]/60 hover:bg-[#2C2925] active:scale-[0.97] cursor-pointer"
          >
            <ControlsIcon className="h-3.5 w-3.5 text-[#D97706]" />
            <span>Customize Controls</span>
          </button>
        </div>
      )}
    </div>
  );
}

const STAGE_MODE_OPTIONS: ReadonlyArray<{
  value: TankStageMode;
  label: string;
}> = [
  { value: 'single', label: 'Single' },
  { value: 'playlist', label: 'Per Round' },
  { value: 'random', label: 'Random' },
];

function TankStageSelector({
  stageMode,
  tankMap,
  stageQueue,
  winScore,
  isHost,
  editingRoundIndex,
  onChangeEditingRoundIndex,
}: {
  stageMode: TankStageMode;
  tankMap: TankMapId;
  stageQueue: TankMapId[];
  winScore: number;
  isHost: boolean;
  editingRoundIndex: number | null;
  onChangeEditingRoundIndex: (next: number | null) => void;
}): JSX.Element {
  const activeEditingIndex =
    isHost &&
    stageMode === 'playlist' &&
    editingRoundIndex !== null &&
    editingRoundIndex < stageQueue.length
      ? editingRoundIndex
      : null;

  const isQueueFull = stageQueue.length >= TANK_MAX_STAGE_QUEUE;

  const handleModeSelect = (nextMode: TankStageMode): void => {
    if (!isHost || nextMode === stageMode) {
      return;
    }
    onChangeEditingRoundIndex(null);
    if (nextMode === 'playlist' && stageQueue.length === 0) {
      socketClient.updateSettings({
        tankStageMode: nextMode,
        tankStageQueue: [tankMap],
      });
      return;
    }
    socketClient.updateSettings({ tankStageMode: nextMode });
  };

  const handleRemoveRound = (index: number): void => {
    if (!isHost || stageQueue.length <= 1) {
      return;
    }
    const nextQueue = stageQueue.filter((_, i) => i !== index);
    if (activeEditingIndex !== null) {
      if (activeEditingIndex === index) {
        onChangeEditingRoundIndex(null);
      } else if (activeEditingIndex > index) {
        onChangeEditingRoundIndex(activeEditingIndex - 1);
      }
    }
    socketClient.updateSettings({ tankStageQueue: nextQueue });
  };

  const handleMapClickInPlaylist = (mapId: TankMapId): void => {
    if (!isHost) {
      return;
    }
    if (activeEditingIndex !== null) {
      const nextQueue = [...stageQueue];
      nextQueue[activeEditingIndex] = mapId;
      onChangeEditingRoundIndex(null);
      socketClient.updateSettings({ tankStageQueue: nextQueue });
      return;
    }
    if (isQueueFull) {
      return;
    }
    socketClient.updateSettings({ tankStageQueue: [...stageQueue, mapId] });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#A8A29E]">Map</span>
        <div
          role="radiogroup"
          aria-label="Stage selection mode"
          className="inline-flex rounded-[9px] border border-[#3A3631] bg-[#181715] p-0.5"
        >
          {STAGE_MODE_OPTIONS.map((opt) => {
            const active = opt.value === stageMode;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!isHost}
                onClick={() => handleModeSelect(opt.value)}
                className={`rounded-[7px] px-2.5 py-1 text-[11px] font-bold transition-[transform,background-color,color] duration-150 ${
                  active
                    ? 'bg-[#D97706] text-[#181715]'
                    : 'text-[#A8A29E] hover:text-[#F5F5F4]'
                } ${
                  isHost
                    ? 'cursor-pointer active:scale-[0.97]'
                    : 'cursor-default opacity-90'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {stageMode === 'single' && (
        <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-0.5 sm:max-h-none sm:gap-1.5 sm:overflow-visible [@media(max-height:500px)]:max-h-20 [@media(max-height:500px)]:overflow-y-auto">
          {ALL_TANK_MAP_IDS.map((id) => {
            const active = id === tankMap;
            return (
              <button
                key={id}
                type="button"
                disabled={!isHost}
                onClick={() => {
                  if (isHost && !active) {
                    socketClient.updateSettings({ tankMap: id });
                  }
                }}
                className={`rounded-[8px] border px-2 py-0.5 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 sm:px-2.5 sm:py-1 sm:text-xs ${
                  active
                    ? 'border-[#D97706] bg-[#2C2925] text-[#F5F5F4]'
                    : 'border-[#3A3631] bg-[#181715] text-[#A8A29E]'
                } ${
                  isHost
                    ? 'cursor-pointer hover:border-[#575049] hover:text-[#F5F5F4] active:scale-[0.98]'
                    : 'cursor-default opacity-90'
                }`}
              >
                {TANK_MAPS[id].name}
              </button>
            );
          })}
        </div>
      )}

      {stageMode === 'playlist' && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 rounded-[12px] border border-[#3A3631] bg-[#181715] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#A8A29E]">
                  Round Queue
                </span>
                <span className="rounded bg-[#22201D] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#D6D3D1] tabular-nums">
                  {stageQueue.length}/{TANK_MAX_STAGE_QUEUE}
                </span>
              </div>

              {isHost && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeEditingRoundIndex(null);
                      socketClient.updateSettings({
                        tankStageQueue: buildVariedStageQueue(winScore),
                      });
                    }}
                    className="rounded-[7px] border border-[#D97706]/50 bg-[#D97706]/15 px-2 py-0.5 text-[11px] font-bold text-[#F59E0B] transition-[background-color,border-color,color] duration-150 hover:border-[#D97706] hover:bg-[#D97706] hover:text-[#181715] cursor-pointer active:scale-[0.97]"
                  >
                    Fill {winScore}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeEditingRoundIndex(null);
                      socketClient.updateSettings({
                        tankStageQueue: [tankMap],
                      });
                    }}
                    className="rounded-[7px] border border-[#3A3631] bg-[#22201D] px-2 py-0.5 text-[11px] font-semibold text-[#A8A29E] transition-[background-color,color] duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] cursor-pointer active:scale-[0.97]"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>

            {activeEditingIndex !== null && (
              <span className="text-[11px] font-semibold text-[#F59E0B]">
                Pick a map below to replace R{activeEditingIndex + 1}
              </span>
            )}

            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
              {stageQueue.map((mapId, index) => {
                const mapName = TANK_MAPS[mapId]?.name ?? mapId;
                const isEditing = activeEditingIndex === index;

                if (!isHost) {
                  return (
                    <span
                      key={`${mapId}-${index}`}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-[#3A3631] bg-[#22201D] px-2 py-1 text-[11px] font-semibold text-[#E7E5E4]"
                    >
                      <span className="font-mono text-[#D97706] tabular-nums">
                        R{index + 1}
                      </span>
                      <span className="text-[#575049]">·</span>
                      <span>{mapName}</span>
                    </span>
                  );
                }

                return (
                  <div
                    key={`${mapId}-${index}`}
                    className={`inline-flex items-center rounded-[8px] border transition-[border-color,background-color] duration-150 ${
                      isEditing
                        ? 'border-[#D97706] bg-[#2C2925] ring-1 ring-[#D97706]'
                        : 'border-[#3A3631] bg-[#22201D] hover:border-[#575049]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onChangeEditingRoundIndex(isEditing ? null : index)
                      }
                      title={
                        isEditing
                          ? 'Cancel replacing this round'
                          : `Click to replace Round ${index + 1}`
                      }
                      className="inline-flex items-center gap-1 py-1 pl-2 pr-1.5 text-[11px] font-semibold text-[#F5F5F4] cursor-pointer"
                    >
                      <span className="font-mono text-[#D97706] tabular-nums">
                        R{index + 1}
                      </span>
                      <span className="text-[#575049]">·</span>
                      <span>{mapName}</span>
                    </button>
                    <button
                      type="button"
                      disabled={stageQueue.length <= 1}
                      aria-label={`Remove Round ${index + 1}`}
                      title={
                        stageQueue.length <= 1
                          ? 'At least 1 round required'
                          : `Remove Round ${index + 1}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveRound(index);
                      }}
                      className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded text-xs leading-none text-[#A8A29E] transition-colors hover:bg-[#3A3631] hover:text-[#F5F5F4] disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-[#A8A29E]">
              Rounds play in order and loop if the match continues.
            </p>
          </div>

          {isHost && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-[#A8A29E]">
                {activeEditingIndex !== null
                  ? `Select stage for R${activeEditingIndex + 1}:`
                  : isQueueFull
                    ? `Queue full (${TANK_MAX_STAGE_QUEUE}/${TANK_MAX_STAGE_QUEUE}) — click a round chip above to replace it.`
                    : 'Click a map to append as next round:'}
              </span>
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto pr-0.5 sm:max-h-none sm:gap-1.5 sm:overflow-visible [@media(max-height:500px)]:max-h-20 [@media(max-height:500px)]:overflow-y-auto">
                {ALL_TANK_MAP_IDS.map((id) => {
                  const disabled = activeEditingIndex === null && isQueueFull;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleMapClickInPlaylist(id)}
                      className={`rounded-[8px] border px-2 py-0.5 text-[11px] font-semibold transition-[transform,background-color,border-color,color] duration-150 sm:px-2.5 sm:py-1 sm:text-xs ${
                        activeEditingIndex !== null
                          ? 'border-[#D97706]/45 bg-[#181715] text-[#F5F5F4] hover:border-[#D97706] hover:bg-[#2C2925] cursor-pointer active:scale-[0.97]'
                          : disabled
                            ? 'border-[#3A3631] bg-[#181715] text-[#A8A29E] opacity-40 cursor-not-allowed'
                            : 'border-[#3A3631] bg-[#181715] text-[#A8A29E] hover:border-[#575049] hover:text-[#F5F5F4] cursor-pointer active:scale-[0.97]'
                      }`}
                    >
                      {activeEditingIndex === null ? `+ ${TANK_MAPS[id].name}` : TANK_MAPS[id].name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {stageMode === 'random' && (
        <div className="rounded-[12px] border border-[#3A3631] bg-[#181715] px-3 py-2.5 text-xs font-medium text-[#D6D3D1]">
          A different random stage from all 14 maps loads every round (no back-to-back repeats).
        </div>
      )}
    </div>
  );
}

export function LobbyScreen({
  room,
  localPlayerId,
  connected,
  pingMs = null,
  error,
  onClearError,
  onOpenSettings,
  onOpenCustomizeControls,
  onLeaveRoom,
  voiceState,
  onToggleMic,
  onClearVoiceError,
  chatMessages,
  onSendChat,
  canInstallApp = false,
  isIosSafari = false,
  isStandalone = false,
  onInstallApp,
}: LobbyScreenProps): JSX.Element {
  const [name, setName] = useState<string>(getInitialName);
  const [selectedColor, setSelectedColor] = useState<string>(getInitialColor);
  const [tankCustomization, setTankCustomization] = useState<TankCustomization>(
    getInitialTankCustomization
  );
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [editingRoundIndex, setEditingRoundIndex] = useState<number | null>(null);
  const [joinCode, setJoinCode] = useState<string>(getInitialRoomCode);
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [iosInstallOpen, setIosInstallOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  const localPlayerFromRoom =
    room && localPlayerId
      ? (room.players.find((p) => p.id === localPlayerId) ?? null)
      : null;

  useEffect(() => {
    if (!localPlayerFromRoom?.tankCustomization) {
      return;
    }
    const synced = sanitizeTankCustomization(localPlayerFromRoom.tankCustomization);
    setTankCustomization((prev) => {
      if (
        prev.hull === synced.hull &&
        prev.turret === synced.turret &&
        prev.pattern === synced.pattern &&
        prev.accent === synced.accent
      ) {
        return prev;
      }
      try {
        window.localStorage.setItem(TANK_CUSTOM_STORAGE_KEY, JSON.stringify(synced));
      } catch {
        // Ignore storage errors
      }
      return synced;
    });
  }, [localPlayerFromRoom?.tankCustomization]);

  useEffect(() => {
    if (room === null) {
      setEditingRoundIndex(null);
    }
  }, [room]);

  useEffect(() => {
    const feed = chatFeedRef.current;
    if (feed) {
      feed.scrollTop = feed.scrollHeight;
    }
  }, [chatMessages]);

  const handleNameChange = (value: string): void => {
    setName(value);
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, value);
    } catch {
      // Ignore storage errors
    }
  };

  const handleColorSave = (hex: string): void => {
    setSelectedColor(hex);
    try {
      window.localStorage.setItem(COLOR_STORAGE_KEY, hex);
    } catch {
      // Ignore storage errors
    }
  };

  const handleTankCustomizationSave = (next: TankCustomization): TankCustomization => {
    const clean = sanitizeTankCustomization(next);
    setTankCustomization(clean);
    try {
      window.localStorage.setItem(TANK_CUSTOM_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage errors
    }
    return clean;
  };

  const handleCreateRoom = (): void => {
    const cleanName = sanitizeName(name);
    handleNameChange(cleanName);
    socketClient.createRoom(cleanName, selectedColor, tankCustomization);
  };

  const handleJoinRoom = (e?: FormEvent): void => {
    e?.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      return;
    }
    const cleanName = sanitizeName(name);
    handleNameChange(cleanName);
    socketClient.joinRoom(cleanCode, cleanName, selectedColor, tankCustomization);
  };

  if (room === null) {
    const cleanJoinCode = joinCode.trim().toUpperCase();
    const canJoin = connected && cleanJoinCode.length === 4;

    return (
      <>
        <div
          className="lobby-asphalt-bg flex h-full w-full flex-col overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 [@media(max-height:500px)]:py-2"
          style={{
            paddingLeft: 'max(1rem, env(safe-area-inset-left))',
            paddingRight: 'max(1rem, env(safe-area-inset-right))',
            paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
          }}
        >
          <header className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-2">
            <ConnectionStatus connected={connected} pingMs={pingMs} />
            <div className="flex items-center gap-2">
              {!isStandalone && (canInstallApp || isIosSafari) && (
                <button
                  type="button"
                  onClick={() => {
                    if (canInstallApp) {
                      onInstallApp?.();
                    } else if (isIosSafari) {
                      setIosInstallOpen((prev) => !prev);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color,border-color] duration-150 hover:border-[#D97706]/60 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
                >
                  <InstallIcon className="h-3.5 w-3.5 text-[#D97706]" />
                  <span>Install</span>
                </button>
              )}
              {onOpenCustomizeControls && (
                <button
                  type="button"
                  onClick={onOpenCustomizeControls}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color,border-color] duration-150 hover:border-[#D97706]/60 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
                >
                  <ControlsIcon className="h-3.5 w-3.5 text-[#D97706]" />
                  <span>Controls</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
              >
                <SettingsIcon className="h-3.5 w-3.5 text-[#A8A29E]" />
                <span>Settings</span>
              </button>
            </div>
          </header>

          <main className="mx-auto my-auto flex w-full max-w-md flex-col gap-5 py-6 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:py-3">
            <div className="flex flex-col items-center gap-3 text-center [@media(max-height:500px)]:gap-1.5">
              <ActionEmblem className="h-20 w-20 [@media(max-height:500px)]:h-14 [@media(max-height:500px)]:w-14" />
              <div className="flex flex-col items-center gap-0.5">
                <h1 className="text-3xl font-black tracking-tight text-[#F5F5F4] sm:text-4xl">
                  Tank <span className="text-[#D97706]">Action</span>
                </h1>
                <span className="text-xs font-semibold tracking-wider text-[#A8A29E] uppercase">
                  Multiplayer Tank Arena
                </span>
              </div>
            </div>

            <ErrorBanner error={error} onClearError={onClearError} />

            <section className="flex flex-col gap-4 rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] sm:p-5">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="player-name-input"
                  className="text-xs font-semibold text-[#A8A29E]"
                >
                  Name
                </label>
                <input
                  id="player-name-input"
                  type="text"
                  value={name}
                  maxLength={16}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Player"
                  className="w-full rounded-[10px] border border-[#3A3631] bg-[#181715] px-3.5 py-2.5 text-base font-semibold text-[#F5F5F4] placeholder-[#A8A29E]/50 outline-none transition-[border-color] duration-150 focus:border-[#D97706]"
                />
              </div>

              <YourTankCard
                color={selectedColor}
                customization={tankCustomization}
                onSelectColor={handleColorSave}
                onOpenCustomizer={() => setCustomizerOpen(true)}
                onOpenControlsCustomizer={onOpenCustomizeControls}
              />

              <button
                type="button"
                disabled={!connected}
                onClick={handleCreateRoom}
                className="w-full rounded-[10px] bg-[#D97706] px-5 py-3 text-base font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Create Room
              </button>

              <div className="border-t border-[#3A3631]" />

              <form onSubmit={handleJoinRoom} className="flex flex-col gap-1.5">
                <label
                  htmlFor="room-code-input"
                  className="text-xs font-semibold text-[#A8A29E]"
                >
                  Room Code
                </label>
                <div className="flex gap-2">
                  <input
                    id="room-code-input"
                    type="text"
                    value={joinCode}
                    maxLength={4}
                    onChange={(e) =>
                      setJoinCode(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
                      )
                    }
                    placeholder="ABCD"
                    className="w-full min-w-0 rounded-[10px] border border-[#3A3631] bg-[#181715] px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.22em] text-[#F5F5F4] uppercase placeholder-[#A8A29E]/40 outline-none transition-[border-color] duration-150 focus:border-[#D97706] tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={!canJoin}
                    className={`shrink-0 rounded-[10px] px-5 py-2.5 text-sm font-bold transition-[transform,background-color] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer ${
                      canJoin
                        ? 'bg-[#C2410C] text-[#F5F5F4] hover:bg-[#9A3412]'
                        : 'bg-[#2C2925] text-[#A8A29E]'
                    }`}
                  >
                    Join
                  </button>
                </div>
              </form>
            </section>
          </main>
        </div>

        <TankCustomizerModal
          open={customizerOpen}
          onClose={() => setCustomizerOpen(false)}
          color={selectedColor}
          customization={tankCustomization}
          onSelectColor={handleColorSave}
          onChangeCustomization={(next) => {
            handleTankCustomizationSave(next);
          }}
        />

        {iosInstallOpen && isIosSafari && !isStandalone && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={() => setIosInstallOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="animate-modal-enter w-full max-w-xs rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]"
            >
              <h2 id="ios-install-title" className="text-sm font-bold text-[#F5F5F4]">
                Install Tank Action
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#D6D3D1]">
                In Safari, tap Share then Add to Home Screen
              </p>
              <button
                type="button"
                onClick={() => setIosInstallOpen(false)}
                className="mt-3.5 w-full cursor-pointer rounded-[10px] bg-[#D97706] px-4 py-2 text-xs font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  const settings = room.settings ?? DEFAULT_ROOM_SETTINGS;
  const isHost = localPlayerId !== null && room.hostId === localPlayerId;
  const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
  const inviteUrl = `${window.location.origin}/?room=${room.code}`;
  const maxPlayers = getMaxPlayersForMode(room.mode);
  const slots: PlayerSlot[] = Array.from({ length: maxPlayers }, (_, slot) => slot as PlayerSlot);
  const canStart = connected && room.players.length >= MIN_PLAYERS;
  const tankFormat: TankTeamFormat =
    settings.tankFormat ?? (settings.tankTeamMode ? '2v2' : 'ffa');
  const isTankTeamMode = room.mode === 'tank' && tankFormat !== 'ffa';
  const isTriTeam = room.mode === 'tank' && tankFormat === '2v2v2';
  const showTeamBadges = isTankTeamMode;
  const teamOptions: TeamId[] = isTriTeam ? [0, 1, 2] : [0, 1];
  const redCount = room.players.filter((p) => p.team === 0).length;
  const blueCount = room.players.filter((p) => p.team === 1).length;
  const greenCount = room.players.filter((p) => p.team === 2).length;
  const teamCap = tankFormat === '3v3' ? 3 : 2;
  const localSpeaking = Boolean(
    localPlayerId &&
      voiceState?.joined &&
      !voiceState.micMuted &&
      voiceState.speakingIds.includes(localPlayerId)
  );
  const colorLockedReason = isTankTeamMode
    ? 'Tank colors match your team in 2v2 / 3v3 / 2v2v2.'
    : undefined;
  const activeTankColor =
    isTankTeamMode && localPlayer
      ? TEAM_COLORS[localPlayer.team % TEAM_COLORS.length]
      : (localPlayer?.color ?? selectedColor);
  const activeTankCustomization = localPlayer?.tankCustomization
    ? sanitizeTankCustomization(localPlayer.tankCustomization)
    : tankCustomization;
  const takenColors = new Set(
    room.players
      .filter((p) => p.id !== localPlayerId && !p.isBot)
      .map((p) => p.color)
  );
  const stageMode: TankStageMode = settings.tankStageMode ?? 'single';
  const stageQueue: TankMapId[] = settings.tankStageQueue?.length
    ? settings.tankStageQueue
    : [settings.tankMap];

  const modeTabs: ReadonlyArray<{ id: GameModeId; label: string }> = [
    { id: 'tank', label: 'Tank Fight' },
    { id: 'royale', label: 'Battle Royale' },
  ];
  const handleCopyText = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  return (
    <>
      <div
        className="lobby-asphalt-bg h-full w-full overflow-y-auto px-4 py-3 sm:px-6 sm:py-5 [@media(max-height:500px)]:py-2"
      style={{
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 [@media(max-height:500px)]:gap-2.5">
        {/* Top Bar */}
        <header className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
              className="rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
            >
              Leave
            </button>

            <button
              type="button"
              onClick={() => handleCopyText(room.code)}
              title="Copy room code"
              className="inline-flex items-center gap-2 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#A8A29E] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
            >
              <span>Room</span>
              <span className="selectable font-mono text-sm font-bold tracking-widest text-[#D97706] tabular-nums">
                {room.code}
              </span>
              {copied && <span className="text-[11px] text-emerald-400">Copied</span>}
            </button>

            <button
              type="button"
              aria-expanded={inviteOpen}
              onClick={() => setInviteOpen((prev) => !prev)}
              className={`rounded-[10px] border px-3 py-1.5 text-xs font-semibold transition-[transform,background-color,border-color] duration-150 active:scale-[0.98] cursor-pointer ${
                inviteOpen
                  ? 'border-[#D97706] bg-[#2C2925] text-[#F5F5F4]'
                  : 'border-[#3A3631] bg-[#22201D] text-[#F5F5F4] hover:bg-[#2C2925]'
              }`}
            >
              Invite
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <ConnectionStatus connected={connected} pingMs={pingMs} />

            {voiceState?.supported && onToggleMic && (
              <button
                type="button"
                disabled={voiceState.connecting && !voiceState.joined}
                onClick={onToggleMic}
                aria-label={
                  !voiceState.joined
                    ? 'Join voice chat'
                    : voiceState.micMuted
                      ? 'Unmute microphone'
                      : 'Mute microphone'
                }
                title={
                  !voiceState.joined
                    ? 'Tap to talk'
                    : voiceState.micMuted
                      ? 'Tap to unmute'
                      : 'Tap to mute'
                }
                className={`inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-xs font-semibold transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  !voiceState.joined
                    ? 'border-[#3A3631] bg-[#22201D] text-[#F5F5F4] hover:bg-[#2C2925]'
                    : voiceState.micMuted
                      ? 'border-red-800/70 bg-red-950/60 text-red-200 hover:bg-red-900/60'
                      : 'border-emerald-700/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/55'
                }`}
              >
                {!voiceState.joined ? (
                  <>
                    <MicIcon className="h-3.5 w-3.5 text-[#A8A29E]" />
                    <span>{voiceState.connecting ? 'Mic…' : 'Mic'}</span>
                  </>
                ) : voiceState.micMuted ? (
                  <>
                    <MicOffIcon className="h-3.5 w-3.5 text-red-300" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <MicIcon className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Mic On</span>
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        localSpeaking ? 'bg-emerald-300' : 'bg-emerald-400/75'
                      }`}
                    />
                  </>
                )}
              </button>
            )}

            {onOpenCustomizeControls && (
              <button
                type="button"
                onClick={onOpenCustomizeControls}
                className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color,border-color] duration-150 hover:border-[#D97706]/60 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
              >
                <ControlsIcon className="h-3.5 w-3.5 text-[#D97706]" />
                <span>Controls</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
            >
              <SettingsIcon className="h-3.5 w-3.5 text-[#A8A29E]" />
              <span>Settings</span>
            </button>
          </div>

          {inviteOpen && (
            <div className="animate-modal-enter absolute left-0 top-11 z-30 flex w-full max-w-xs items-center gap-3.5 rounded-[20px] border border-[#3A3631] bg-[#22201D] p-3 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
              <div className="shrink-0 rounded-[8px] bg-[#F5F5F4] p-1.5">
                <QRCodeSVG
                  value={inviteUrl}
                  size={84}
                  bgColor="#F5F5F4"
                  fgColor="#181715"
                  level="M"
                />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <span className="selectable truncate font-mono text-xs text-[#A8A29E]">
                  {inviteUrl}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(inviteUrl)}
                    className="rounded-[8px] bg-[#D97706] px-3 py-1.5 text-xs font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] cursor-pointer"
                  >
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteOpen(false)}
                    className="rounded-[8px] bg-[#2C2925] px-2.5 py-1.5 text-xs font-semibold text-[#A8A29E] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </header>

        <ErrorBanner error={error} onClearError={onClearError} />

        {voiceState?.error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[14px] border border-[#3A3631] bg-[#22201D] px-3.5 py-2 text-xs font-medium text-[#E7E5E4]"
          >
            <span>{voiceState.error}</span>
            {onClearVoiceError && (
              <button
                type="button"
                onClick={onClearVoiceError}
                className="shrink-0 cursor-pointer rounded-[8px] px-2 py-0.5 text-[11px] font-semibold text-[#A8A29E] transition-[transform,background-color,color] duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.98]"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Main 2-column desktop / 1-column mobile layout */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[5fr_7fr]">
          {/* Players Roster */}
          <section className="flex flex-col justify-between rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-[#F5F5F4]">Players</h2>
                  {showTeamBadges && (
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#A8A29E] tabular-nums">
                      <span className="inline-flex items-center gap-1 text-red-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
                        Red {redCount}/{teamCap}
                      </span>
                      <span className="text-[#575049]">·</span>
                      <span className="inline-flex items-center gap-1 text-blue-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" />
                        Blue {blueCount}/{teamCap}
                      </span>
                      {isTriTeam && (
                        <>
                          <span className="text-[#575049]">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                            Green {greenCount}/{teamCap}
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </div>
                <span className="font-mono text-xs font-semibold text-[#A8A29E] tabular-nums">
                  {room.players.length}/{maxPlayers}
                </span>
              </div>

              <div className={room.mode === 'royale'
                ? 'grid grid-cols-2 gap-x-3 border-t border-[#3A3631]'
                : 'divide-y divide-[#3A3631] border-t border-[#3A3631]'}>
                {slots.map((slot) => {
                  const player = room.players.find((p) => p.slot === slot);
                  const color = player?.color ?? PLAYER_COLORS[slot % PLAYER_COLORS.length];

                  if (!player) {
                    return (
                      <div
                        key={slot}
                        className={`flex items-center justify-between py-2 ${
                          room.mode === 'royale' ? 'border-b border-[#3A3631]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3 w-3 rounded-full opacity-30"
                            style={{ backgroundColor: color }}
                          />
                          <span className="text-sm text-[#A8A29E]/60">Open</span>
                        </div>
                      </div>
                    );
                  }

                  const isPlayerHost = player.id === room.hostId;
                  const isLocal = player.id === localPlayerId;
                  const isReady = player.ready || isPlayerHost || Boolean(player.isBot);
                  const canPickTeam =
                    showTeamBadges && (isHost || (isLocal && !player.teamLocked));
                  const displayColor =
                    isTankTeamMode
                      ? TEAM_COLORS[player.team % TEAM_COLORS.length]
                      : player.color;
                  const voicePeer = voiceState?.peers.find((p) => p.playerId === player.id);
                  const inVoice = isLocal
                    ? Boolean(voiceState?.joined || voicePeer?.joined)
                    : Boolean(voicePeer?.joined);
                  const isVoiceMuted = isLocal
                    ? Boolean(voiceState?.micMuted)
                    : Boolean(voicePeer?.muted);
                  const isSpeaking =
                    inVoice &&
                    !isVoiceMuted &&
                    Boolean(voiceState?.speakingIds.includes(player.id));

                  return (
                    <div
                      key={player.id}
                      className={`flex items-center justify-between gap-2 py-2 ${
                        room.mode === 'royale' ? 'border-b border-[#3A3631]' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <TankIcon
                          color={displayColor}
                          customization={player.tankCustomization}
                          className="h-5 w-7 shrink-0"
                        />
                        <span className="truncate text-sm font-semibold text-[#F5F5F4]">
                          {player.name}
                        </span>
                        {isLocal && (
                          <span className="text-xs font-medium text-[#D97706]">You</span>
                        )}
                        {isPlayerHost && (
                          <span className="rounded bg-[#2C2925] px-1.5 py-0.5 text-[11px] font-semibold text-[#A8A29E]">
                            Host
                          </span>
                        )}
                        {player.isBot && (
                          <span className="rounded bg-[#2C2925] px-1.5 py-0.5 text-[11px] font-semibold text-[#A8A29E]">
                            Bot
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {showTeamBadges && (
                          <div className="flex items-center gap-1">
                            {canPickTeam ? (
                              <div
                                role="group"
                                aria-label={`Team for ${player.name}`}
                                className="inline-flex items-center gap-0.5 rounded-[7px] border border-[#3A3631] bg-[#181715] p-0.5 tabular-nums"
                              >
                                {teamOptions.map((teamId) => {
                                  const isSelected = player.team === teamId;
                                  return (
                                    <button
                                      key={teamId}
                                      type="button"
                                      disabled={!connected || isSelected}
                                      aria-pressed={isSelected}
                                      title={`${TEAM_NAMES[teamId]} team`}
                                      onClick={() => socketClient.switchTeam(player.id, teamId)}
                                      className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-[5px] border px-1.5 text-[11px] font-bold tabular-nums transition-[transform,background-color,border-color,color] duration-150 ${
                                        isSelected
                                          ? `${TEAM_PILL_ACTIVE_CLASSES[teamId]} cursor-default`
                                          : 'border-[#3A3631] bg-[#2C2925] text-[#A8A29E] hover:text-[#F5F5F4] cursor-pointer active:scale-[0.96]'
                                      } ${!connected ? 'cursor-not-allowed opacity-50' : ''}`}
                                    >
                                      {TEAM_SHORT_LABELS[teamId]}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <span
                                  className={`rounded-[6px] border px-1.5 py-0.5 text-[11px] font-semibold opacity-90 ${TEAM_BADGE_CLASSES[player.team]}`}
                                >
                                  {TEAM_NAMES[player.team] ?? 'Red'}
                                </span>
                                {player.teamLocked && (
                                  <span
                                    role="img"
                                    aria-label="Team locked by host"
                                    title="Team locked by host"
                                    className="inline-flex items-center text-[#F59E0B]"
                                  >
                                    <LockIcon className="h-3.5 w-3.5" />
                                  </span>
                                )}
                              </div>
                            )}

                            {isHost && player.id !== localPlayerId && (
                              <button
                                type="button"
                                disabled={!connected}
                                onClick={() => socketClient.toggleTeamLock(player.id)}
                                aria-label={
                                  player.teamLocked
                                    ? `Unlock ${player.name} team`
                                    : `Lock ${player.name} to team`
                                }
                                title={
                                  player.teamLocked
                                    ? 'Unlock player team'
                                    : 'Lock player to team'
                                }
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-[7px] border transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                                  player.teamLocked
                                    ? 'border-[#D97706]/50 bg-[#D97706]/20 text-[#F59E0B]'
                                    : 'border-[#3A3631] bg-[#2C2925] text-[#A8A29E] hover:text-[#F5F5F4]'
                                }`}
                              >
                                {player.teamLocked ? (
                                  <LockIcon className="h-3.5 w-3.5" />
                                ) : (
                                  <UnlockIcon className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                        {inVoice && (
                          isVoiceMuted ? (
                            <MicOffIcon className="h-3.5 w-3.5 text-red-300/80" />
                          ) : (
                            <span
                              title={isSpeaking ? 'Speaking' : 'In voice'}
                              className="inline-flex items-center gap-1"
                            >
                              <MicIcon
                                className={`h-3.5 w-3.5 ${
                                  isSpeaking ? 'text-emerald-400' : 'text-[#A8A29E]'
                                }`}
                              />
                              {isSpeaking && (
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                              )}
                            </span>
                          )
                        )}
                        {isReady ? (
                          <svg
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            aria-label="Ready"
                            className="h-4 w-4 text-emerald-400"
                          >
                            <path
                              fillRule="evenodd"
                              d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42-.003l-3.75-3.78a1 1 0 1 1 1.42-1.41l3.04 3.065 6.54-6.58a1 1 0 0 1 1.414-.006Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        ) : (
                          <span className="text-xs text-[#A8A29E]">Waiting</span>
                        )}
                        {isHost && player.id !== localPlayerId && (
                          <button
                            type="button"
                            onClick={() => socketClient.kickPlayer(player.id)}
                            aria-label={`Remove ${player.name}`}
                            title="Remove"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-transparent text-sm leading-none text-[#A8A29E] transition-[transform,background-color,border-color,color] duration-150 hover:border-red-800/60 hover:bg-red-950/55 hover:text-red-200 active:scale-[0.98] cursor-pointer"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <section className="mt-3 rounded-[14px] border border-[#3A3631] bg-[#181715] p-3">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#D6D3D1]">
                  Lobby Chat
                </h3>
                <div
                  ref={chatFeedRef}
                  aria-live="polite"
                  className="mb-2 flex max-h-40 min-h-20 flex-col gap-2 overflow-y-auto rounded-[9px] border border-[#332F2B] bg-[#151412] p-2"
                >
                  {chatMessages.length === 0 ? (
                    <p className="my-auto text-center text-xs text-[#78716C]">
                      Say hello to your room.
                    </p>
                  ) : (
                    chatMessages.map((message) => (
                      <div key={message.id} className="flex min-w-0 items-start gap-2 text-xs">
                        <span
                          aria-hidden="true"
                          className="mt-1 h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: message.playerColor }}
                        />
                        <p className="min-w-0 break-words text-[#D6D3D1]">
                          <span className="mr-1 font-bold text-[#F5F5F4]">
                            {message.playerName}
                          </span>
                          {message.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                <form
                  className="flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = chatDraft.trim();
                    if (!text) return;
                    onSendChat(text);
                    setChatDraft('');
                  }}
                >
                  <input
                    value={chatDraft}
                    onChange={(event) => setChatDraft(event.target.value)}
                    onKeyDown={(event) => event.stopPropagation()}
                    onKeyUp={(event) => event.stopPropagation()}
                    maxLength={80}
                    aria-label="Lobby chat message"
                    placeholder="Message your room…"
                    className="min-w-0 flex-1 rounded-[9px] border border-[#3A3631] bg-[#22201D] px-3 py-2 text-xs text-[#F5F5F4] outline-none placeholder:text-[#78716C] focus:border-[#D97706]"
                  />
                  <button
                    type="submit"
                    disabled={!chatDraft.trim()}
                    className="rounded-[9px] bg-[#D97706] px-3 py-2 text-xs font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#F59E0B] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    Send
                  </button>
                </form>
              </section>

              <div className="mt-1 border-t border-[#332F2B] pt-3">
                <YourTankCard
                  color={activeTankColor}
                  customization={activeTankCustomization}
                  takenColors={takenColors}
                  colorLockedReason={colorLockedReason}
                  disabled={!connected}
                  onSelectColor={(hex) => {
                    handleColorSave(hex);
                    socketClient.selectColor(hex);
                  }}
                  onOpenCustomizer={() => setCustomizerOpen(true)}
                />
              </div>
            </div>

            {isHost && room.players.length < maxPlayers && (
              <div className="flex items-center gap-2 border-t border-[#3A3631] pt-3">
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => socketClient.addBot()}
                  className="flex-1 rounded-[10px] border border-[#3A3631] bg-[#2C2925] px-3.5 py-2 text-xs font-bold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  + Add Bot
                </button>
                {room.mode === 'tank' && (tankFormat === '3v3' || tankFormat === '2v2v2') && (
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => {
                      const needed = maxPlayers - room.players.length;
                      for (let i = 0; i < needed; i++) {
                        socketClient.addBot();
                      }
                    }}
                    className="shrink-0 rounded-[10px] border border-[#D97706]/50 bg-[#D97706]/15 px-3.5 py-2 text-xs font-bold text-[#F59E0B] transition-[transform,background-color,border-color,color] duration-150 hover:border-[#D97706] hover:bg-[#D97706] hover:text-[#181715] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    {tankFormat === '2v2v2' ? 'Fill 2v2v2' : 'Fill 3v3'}
                  </button>
                )}
                {room.mode === 'royale' && (
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => {
                      const needed = maxPlayers - room.players.length;
                      for (let i = 0; i < needed; i++) {
                        socketClient.addBot();
                      }
                    }}
                    className="shrink-0 rounded-[10px] border border-amber-500/40 bg-amber-950/30 px-3.5 py-2 text-xs font-bold text-amber-200 transition-[transform,background-color] duration-150 hover:bg-amber-900/50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    + Fill Bots
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Match Options */}
          <section className="flex flex-col gap-3.5 rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="grid grid-cols-2 gap-1 rounded-[12px] border border-[#3A3631] bg-[#181715] p-1">
              {modeTabs.map((tab) => {
                const selected = room.mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={!isHost}
                    onClick={() => {
                      if (isHost && !selected) {
                        socketClient.selectMode(tab.id);
                      }
                    }}
                    className={`rounded-[8px] py-2 text-xs font-bold transition-[transform,background-color,color] duration-150 sm:text-sm ${
                      selected
                        ? 'bg-[#D97706] text-[#181715]'
                        : 'text-[#A8A29E] hover:text-[#F5F5F4]'
                    } ${
                      isHost
                        ? 'cursor-pointer active:scale-[0.98]'
                        : 'cursor-default opacity-90'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {room.mode === 'royale' && (
              <>
                <div className="rounded-[14px] border border-amber-500/25 bg-amber-950/20 p-3">
                  <h3 className="text-sm font-bold text-amber-100">Scorched Basin</h3>
                  <p className="mt-1 text-xs text-stone-300">10-player Battle Royale · 3400 × 2200</p>
                  <p className="mt-1 text-[11px] text-stone-400">Sniper · EMP mines · Decoy flares · shrinking storm</p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <SettingPillGroup
                    label="Speed"
                    options={TANK_SPEED_PILL_OPTIONS}
                    selectedValue={settings.tankSpeed ?? TANK_DEFAULT_SPEED}
                    isHost={isHost}
                    onSelect={(tankSpeed) => socketClient.updateSettings({ tankSpeed })}
                  />
                  <SettingPillGroup
                    label="Drift"
                    options={TANK_DRIFT_IDS.map((id) => ({ value: id, label: TANK_DRIFT_CONFIG[id].label }))}
                    selectedValue={settings.tankDrift ?? 'classic'}
                    isHost={isHost}
                    onSelect={(tankDrift) => socketClient.updateSettings({ tankDrift })}
                  />
                </div>
              </>
            )}

            {room.mode === 'tank' && (
              <div className="flex flex-col gap-3 divide-y divide-[#3A3631]">
                <TankStageSelector
                  stageMode={stageMode}
                  tankMap={settings.tankMap}
                  stageQueue={stageQueue}
                  winScore={settings.tankWinScore}
                  isHost={isHost}
                  editingRoundIndex={editingRoundIndex}
                  onChangeEditingRoundIndex={setEditingRoundIndex}
                />

                <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-3">
                  <SettingPillGroup
                    label="Mode"
                    options={[
                      { value: 'ffa' as TankTeamFormat, label: 'Free-for-All' },
                      { value: '2v2' as TankTeamFormat, label: '2v2' },
                      { value: '3v3' as TankTeamFormat, label: '3v3' },
                      { value: '2v2v2' as TankTeamFormat, label: '2v2v2' },
                    ]}
                    selectedValue={tankFormat}
                    isHost={isHost}
                    onSelect={(val) =>
                      socketClient.updateSettings({
                        tankFormat: val,
                        tankTeamMode: val !== 'ffa',
                      })
                    }
                  />

                  <SettingPillGroup
                    label="Win Score"
                    options={SCORE_LIMIT_OPTIONS.map((score) => ({
                      value: score,
                      label: `${score}`,
                    }))}
                    selectedValue={settings.tankWinScore}
                    isHost={isHost}
                    onSelect={(tankWinScore) => socketClient.updateSettings({ tankWinScore })}
                  />

                  <SettingPillGroup
                    label="Reload"
                    options={TANK_RELOAD_OPTIONS}
                    selectedValue={settings.tankReloadMs}
                    isHost={isHost}
                    onSelect={(tankReloadMs) => socketClient.updateSettings({ tankReloadMs })}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2">
                  <SettingPillGroup
                    label="Speed (Tanks & Bullets)"
                    options={TANK_SPEED_PILL_OPTIONS}
                    selectedValue={settings.tankSpeed ?? TANK_DEFAULT_SPEED}
                    isHost={isHost}
                    onSelect={(tankSpeed) => socketClient.updateSettings({ tankSpeed })}
                  />

                  <SettingPillGroup
                    label="Drift"
                    options={TANK_DRIFT_IDS.map((id) => ({
                      value: id,
                      label: TANK_DRIFT_CONFIG[id].label,
                    }))}
                    selectedValue={settings.tankDrift ?? 'classic'}
                    isHost={isHost}
                    onSelect={(tankDrift) => socketClient.updateSettings({ tankDrift })}
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Bottom Primary Action */}
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
          {isHost ? (
            <>
              {!canStart && (
                <span className="text-center text-xs text-[#A8A29E] sm:mr-auto sm:text-left">
                  Need at least {MIN_PLAYERS} players or a bot to start.
                </span>
              )}
              <button
                type="button"
                disabled={!connected}
                onClick={() => socketClient.startGame()}
                className="rounded-[12px] bg-[#D97706] px-7 py-3 text-sm font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer sm:text-base"
              >
                Start Match
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!connected}
              onClick={() => socketClient.toggleReady()}
              className={`rounded-[12px] px-7 py-3 text-sm font-bold transition-[transform,background-color,border-color] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer sm:text-base ${
                localPlayer?.ready
                  ? 'border border-[#3A3631] bg-[#2C2925] text-[#F5F5F4] hover:bg-[#3A3631]'
                  : 'bg-[#D97706] text-[#181715] hover:bg-[#B45309]'
              }`}
            >
              {localPlayer?.ready ? 'Cancel Ready' : 'Ready'}
            </button>
          )}
        </div>
      </div>
    </div>

      <TankCustomizerModal
        open={customizerOpen}
        onClose={() => setCustomizerOpen(false)}
        color={activeTankColor}
        customization={activeTankCustomization}
        takenColors={takenColors}
        colorLockedReason={colorLockedReason}
        onSelectColor={(hex) => {
          handleColorSave(hex);
          socketClient.selectColor(hex);
        }}
        onChangeCustomization={(next) => {
          const clean = handleTankCustomizationSave(next);
          socketClient.selectTankCustomization(clean);
        }}
      />
    </>
  );
}
