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
  RACE_HANDLING_CONFIG,
  RACE_TRACKS,
  sanitizeTankCustomization,
  TANK_DEFAULT_SPEED,
  TANK_DRIFT_CONFIG,
  TANK_MAPS,
  TANK_MAX_STAGE_QUEUE,
  TANK_SPEED_OPTIONS,
  TEAM_COLORS,
  type ChatMessage,
  type GameModeId,
  type RaceHandlingPreset,
  type RaceTrackId,
  type RoomState,
  type SoccerGoalSize,
  type TankCustomization,
  type TankDriftPreset,
  type TankMapId,
  type TankStageMode,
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
  onLeaveRoom?: () => void;
  voiceState?: VoiceUiState;
  onJoinVoice?: () => void;
  onLeaveVoice?: () => void;
  onToggleVoiceMute?: () => void;
  onClearVoiceError?: () => void;
  chatMessages: ChatMessage[];
  onSendChat: (text: string) => void;
}

const NAME_STORAGE_KEY = 'action24_player_name';
const COLOR_STORAGE_KEY = 'action24_player_color';
const TANK_CUSTOM_STORAGE_KEY = 'action24_tank_customization_v1';
const TANK_RELOAD_OPTIONS: ReadonlyArray<{ value: 2000 | 4000 | 5000; label: string }> = [
  { value: 2000, label: '2.0s Fast' },
  { value: 4000, label: '4.0s Classic' },
  { value: 5000, label: '5.0s Slow' },
];
const RACE_TRACK_IDS: readonly RaceTrackId[] = [
  'speedway',
  'canyon_hairpin',
  'technical_gp',
  'serpent_circuit',
];
const RACE_HANDLING_IDS: readonly RaceHandlingPreset[] = ['formula', 'balanced', 'rally'];
const TANK_DRIFT_IDS: readonly TankDriftPreset[] = ['tight', 'classic', 'drift'];
const SCORE_LIMIT_OPTIONS: readonly number[] = [5, 7];
const SOCCER_GOAL_SIZE_OPTIONS: ReadonlyArray<{ value: SoccerGoalSize; label: string }> = [
  { value: 'big', label: 'Big' },
  { value: 'small', label: 'Small' },
];
const RACE_LAP_OPTIONS: readonly number[] = [3, 5];
const TANK_SPEED_PILL_OPTIONS = TANK_SPEED_OPTIONS.map((v) => ({
  value: v,
  label: `${v.toFixed(v % 1 === 0 ? 1 : (v * 4) % 2 === 0 ? 1 : 2)}x`,
}));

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
      <rect x="10" y="10" width="100" height="100" rx="18" fill="#B45309" />

      <line x1="60" y1="14" x2="60" y2="106" stroke="#181715" strokeOpacity="0.22" strokeWidth="1.5" />
      <line x1="14" y1="60" x2="106" y2="60" stroke="#181715" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Top-Left: Yellow top-down tank */}
      <g transform="translate(35 35) rotate(32)">
        <rect x="-15" y="-12" width="30" height="5" rx="2" fill="#292524" />
        <rect x="-15" y="7" width="30" height="5" rx="2" fill="#292524" />
        <rect x="-13" y="-9" width="26" height="18" rx="4" fill="#FACC15" stroke="#713F12" strokeWidth="1.5" />
        <rect x="4" y="-2.5" width="17" height="5" rx="2" fill="#EAB308" stroke="#713F12" strokeWidth="1.2" />
        <circle cx="-1" cy="0" r="7" fill="#FEF08A" stroke="#713F12" strokeWidth="1.5" />
      </g>

      {/* Top-Right: Black & white soccer ball */}
      <g transform="translate(85 35)">
        <circle cx="0" cy="0" r="15" fill="#F5F5F4" stroke="#181715" strokeWidth="2" />
        <polygon points="0,-6 5.8,-1.8 3.6,5 -3.6,5 -5.8,-1.8" fill="#181715" />
        <path
          d="M0,-6 V-14.5 M5.8,-1.8 L14,-4.5 M3.6,5 L9,12 M-3.6,5 L-9,12 M-5.8,-1.8 L-14,-4.5"
          stroke="#181715"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>

      {/* Bottom-Left: Red top-down car */}
      <g transform="translate(35 85) rotate(-32)">
        <rect x="-13" y="-11" width="7" height="4" rx="1.5" fill="#181715" />
        <rect x="6" y="-11" width="7" height="4" rx="1.5" fill="#181715" />
        <rect x="-13" y="7" width="7" height="4" rx="1.5" fill="#181715" />
        <rect x="6" y="7" width="7" height="4" rx="1.5" fill="#181715" />
        <rect x="-16" y="-8" width="32" height="16" rx="6" fill="#DC2626" stroke="#450A0A" strokeWidth="1.5" />
        <rect x="-15" y="-1.8" width="30" height="3.6" rx="1" fill="#F5F5F4" fillOpacity="0.9" />
        <rect x="-5" y="-5.5" width="12" height="11" rx="3" fill="#292524" />
        <rect x="-2" y="-4" width="6" height="8" rx="1.5" fill="#B91C1C" />
      </g>

      {/* Bottom-Right: Crisp 2-4 badge */}
      <g transform="translate(85 85)">
        <rect x="-19" y="-13" width="38" height="26" rx="7" fill="#181715" fillOpacity="0.55" />
        <text
          x="0"
          y="6.5"
          textAnchor="middle"
          fill="#F5F5F4"
          fontSize="19"
          fontWeight="900"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          letterSpacing="-0.5"
        >
          2-4
        </text>
      </g>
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

function LeaveVoiceIcon({ className }: { className?: string }): JSX.Element {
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
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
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
}: {
  color: string;
  customization: TankCustomization;
  takenColors?: ReadonlySet<string>;
  colorLockedReason?: string;
  disabled?: boolean;
  onSelectColor: (hex: string) => void;
  onOpenCustomizer: () => void;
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
        <button
          type="button"
          onClick={onOpenCustomizer}
          className="inline-flex items-center gap-1.5 rounded-[9px] border border-[#D97706]/60 bg-[#D97706]/15 px-2.5 py-1 text-xs font-bold text-[#F59E0B] transition-[transform,background-color,border-color,color] duration-150 hover:border-[#D97706] hover:bg-[#D97706] hover:text-[#181715] active:scale-[0.97] cursor-pointer"
        >
          <span>Customize Tank</span>
        </button>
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
  onLeaveRoom,
  voiceState,
  onJoinVoice,
  onLeaveVoice,
  onToggleVoiceMute,
  onClearVoiceError,
  chatMessages,
  onSendChat,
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
          <header className="mx-auto flex w-full max-w-md items-center justify-between">
            <ConnectionStatus connected={connected} pingMs={pingMs} />
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98] cursor-pointer"
            >
              <SettingsIcon className="h-3.5 w-3.5 text-[#A8A29E]" />
              <span>Settings</span>
            </button>
          </header>

          <main className="mx-auto my-auto flex w-full max-w-md flex-col gap-5 py-6 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:py-3">
            <div className="flex flex-col items-center gap-3 text-center [@media(max-height:500px)]:gap-1.5">
              <ActionEmblem className="h-20 w-20 [@media(max-height:500px)]:h-14 [@media(max-height:500px)]:w-14" />
              <h1 className="text-3xl font-black tracking-tight text-[#F5F5F4] sm:text-4xl">
                Action <span className="text-[#D97706] tabular-nums">2-4</span>
              </h1>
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
      </>
    );
  }

  const settings = room.settings ?? DEFAULT_ROOM_SETTINGS;
  const isHost = localPlayerId !== null && room.hostId === localPlayerId;
  const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
  const inviteUrl = `${window.location.origin}/?room=${room.code}`;
  const maxPlayers = getMaxPlayersForMode(room.mode);
  const slots = Array.from({ length: maxPlayers }, (_, slot) => slot as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9);
  const canStart = connected && room.players.length >= MIN_PLAYERS;
  const isTankTeamMode = room.mode === 'tank' && settings.tankTeamMode;
  const isSoccerMode = room.mode === 'soccer';
  const showTeamBadges = isSoccerMode || isTankTeamMode;
  const colorLockedReason = isTankTeamMode
    ? 'Primary color uses Team Red/Blue in 2v2 — chassis, turret & trim still show!'
    : isSoccerMode
      ? 'Primary color uses Team Red/Blue in Soccer — chassis, turret & trim still show!'
      : undefined;
  const activeTankColor =
    (isTankTeamMode || isSoccerMode) && localPlayer
      ? (TEAM_COLORS[localPlayer.team] ?? TEAM_COLORS[0])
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
    { id: 'tank', label: 'Tank' },
    { id: 'royale', label: 'Royale' },
    { id: 'soccer', label: 'Soccer' },
    { id: 'race', label: 'Race' },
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
              <span className="font-mono text-sm font-bold tracking-widest text-[#D97706] tabular-nums">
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

            {voiceState?.supported && (
              !voiceState.joined ? (
                <button
                  type="button"
                  disabled={voiceState.connecting}
                  onClick={onJoinVoice}
                  className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#22201D] px-3 py-1.5 text-xs font-semibold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#2C2925] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <MicIcon className="h-3.5 w-3.5 text-[#A8A29E]" />
                  <span>{voiceState.connecting ? 'Joining' : 'Voice'}</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onToggleVoiceMute}
                    aria-label={voiceState.micMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-xs font-semibold transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.98] cursor-pointer ${
                      voiceState.micMuted
                        ? 'border-red-800/70 bg-red-950/60 text-red-200 hover:bg-red-900/60'
                        : 'border-[#3A3631] bg-[#2C2925] text-[#F5F5F4] hover:bg-[#3A3631]'
                    }`}
                  >
                    {voiceState.micMuted ? (
                      <MicOffIcon className="h-3.5 w-3.5 text-red-300" />
                    ) : (
                      <MicIcon
                        className={`h-3.5 w-3.5 ${
                          localPlayerId && voiceState.speakingIds.includes(localPlayerId)
                            ? 'text-emerald-400'
                            : 'text-[#F5F5F4]'
                        }`}
                      />
                    )}
                    <span>{voiceState.micMuted ? 'Muted' : 'Mic On'}</span>
                    {!voiceState.micMuted &&
                      localPlayerId &&
                      voiceState.speakingIds.includes(localPlayerId) && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      )}
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveVoice}
                    aria-label="Leave voice chat"
                    title="Leave voice"
                    className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-[10px] border border-[#3A3631] bg-[#22201D] text-[#A8A29E] transition-[transform,background-color,color] duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
                  >
                    <LeaveVoiceIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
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
                <span className="truncate font-mono text-xs text-[#A8A29E]">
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
              <div className="flex items-center justify-between pb-3">
                <h2 className="text-sm font-bold text-[#F5F5F4]">Players</h2>
                <span className="font-mono text-xs font-semibold text-[#A8A29E] tabular-nums">
                  {room.players.length}/{maxPlayers}
                </span>
              </div>

              <div className={room.mode === 'royale'
                ? 'grid grid-cols-2 gap-x-3 border-t border-[#3A3631]'
                : 'divide-y divide-[#3A3631] border-t border-[#3A3631]'}>
                {slots.map((slot) => {
                  const player = room.players.find((p) => p.slot === slot);
                  const color = player?.color ?? PLAYER_COLORS[slot];

                  if (!player) {
                    return (
                      <div
                        key={slot}
                        className="flex items-center justify-between border-b border-[#3A3631] py-2.5"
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
                  const displayColor =
                    room.mode === 'tank' && settings.tankTeamMode
                      ? (TEAM_COLORS[player.team] ?? TEAM_COLORS[0])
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
                      className="flex items-center justify-between gap-2 border-b border-[#3A3631] py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {room.mode === 'tank' || room.mode === 'royale' ? (
                          <TankIcon
                            color={displayColor}
                            customization={player.tankCustomization}
                            className="h-5 w-7 shrink-0"
                          />
                        ) : (
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        )}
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
                        {showTeamBadges && (
                          <span className="text-[11px] font-semibold text-[#A8A29E]">
                            {player.team === 0 ? 'Red' : 'Blue'}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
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
                        {isHost && !isPlayerHost && (
                          <button
                            type="button"
                            aria-label={`Remove ${player.name}`}
                            title={`Remove ${player.name}`}
                            onClick={() => socketClient.kickPlayer(player.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-red-900/50 bg-red-950/30 text-red-300 transition-[transform,background-color,color] duration-150 hover:bg-red-900/60 hover:text-white active:scale-[0.96] cursor-pointer"
                          >
                            <LeaveVoiceIcon className="h-3.5 w-3.5" />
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
              <div className="border-t border-[#3A3631] pt-3">
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => socketClient.addBot()}
                  className="w-full rounded-[10px] border border-[#3A3631] bg-[#2C2925] px-3.5 py-2 text-xs font-bold text-[#F5F5F4] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  + Add Bot
                </button>
                {room.mode === 'royale' && (
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => {
                      for (let count = room.players.length; count < maxPlayers; count++) socketClient.addBot();
                    }}
                    className="mt-2 w-full rounded-[10px] border border-amber-500/40 bg-amber-950/30 px-3.5 py-2 text-xs font-bold text-amber-200 transition-[transform,background-color] duration-150 hover:bg-amber-900/50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    + Fill Bots
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Game Mode & Match Options */}
          <section className="flex flex-col gap-3.5 rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="grid grid-cols-4 gap-1 rounded-[12px] border border-[#3A3631] bg-[#181715] p-1">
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
                    label="Teams"
                    options={[
                      { value: false, label: 'Free-for-All' },
                      { value: true, label: '2v2 Teams' },
                    ]}
                    selectedValue={settings.tankTeamMode}
                    isHost={isHost}
                    onSelect={(tankTeamMode) => socketClient.updateSettings({ tankTeamMode })}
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

            {room.mode === 'soccer' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SettingPillGroup
                  label="Win Score"
                  options={SCORE_LIMIT_OPTIONS.map((score) => ({
                    value: score,
                    label: `${score} Goals`,
                  }))}
                  selectedValue={settings.soccerWinScore}
                  isHost={isHost}
                  onSelect={(soccerWinScore) => socketClient.updateSettings({ soccerWinScore })}
                />

                <SettingPillGroup
                  label="Goals"
                  options={SOCCER_GOAL_SIZE_OPTIONS}
                  selectedValue={settings.soccerGoalSize ?? 'big'}
                  isHost={isHost}
                  onSelect={(soccerGoalSize) => socketClient.updateSettings({ soccerGoalSize })}
                />

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#A8A29E]">Teams</span>
                  <div className="flex items-center gap-2.5 py-1 text-xs font-semibold text-[#F5F5F4]">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
                      Red
                    </span>
                    <span className="text-[#A8A29E]">vs</span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#2563EB]" />
                      Blue
                    </span>
                  </div>
                </div>
              </div>
            )}

            {room.mode === 'race' && (
              <div className="flex flex-col gap-3 divide-y divide-[#3A3631]">
                <SettingPillGroup
                  label="Track"
                  options={RACE_TRACK_IDS.map((id) => ({
                    value: id,
                    label: RACE_TRACKS[id].name,
                  }))}
                  selectedValue={settings.raceTrack}
                  isHost={isHost}
                  onSelect={(raceTrack) => socketClient.updateSettings({ raceTrack })}
                />

                <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2">
                  <SettingPillGroup
                    label="Handling"
                    options={RACE_HANDLING_IDS.map((id) => ({
                      value: id,
                      label: RACE_HANDLING_CONFIG[id].label,
                    }))}
                    selectedValue={settings.raceHandling}
                    isHost={isHost}
                    onSelect={(raceHandling) => socketClient.updateSettings({ raceHandling })}
                  />

                  <SettingPillGroup
                    label="Laps"
                    options={RACE_LAP_OPTIONS.map((laps) => ({
                      value: laps,
                      label: `${laps} Laps`,
                    }))}
                    selectedValue={settings.raceTotalLaps}
                    isHost={isHost}
                    onSelect={(raceTotalLaps) => socketClient.updateSettings({ raceTotalLaps })}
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
