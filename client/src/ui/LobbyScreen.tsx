import { useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  DEFAULT_ROOM_SETTINGS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_COLORS,
  RACE_HANDLING_CONFIG,
  RACE_TRACKS,
  TANK_MAPS,
  type GameModeId,
  type RaceHandlingPreset,
  type RaceTrackId,
  type RoomState,
  type SoccerGoalSize,
  type TankMapId,
} from '@action24/shared';
import { socketClient } from '../network/SocketClient';

export interface LobbyScreenProps {
  room: RoomState | null;
  localPlayerId: string | null;
  connected: boolean;
  error: string | null;
  onClearError: () => void;
  onLeaveRoom?: () => void;
}

const NAME_STORAGE_KEY = 'action24_player_name';
const TANK_MAP_IDS: readonly TankMapId[] = [
  'rocks',
  'big_block',
  'stony_wood',
  'fortress',
  'spiral',
  'zones',
  'edgy',
];
const TANK_RELOAD_OPTIONS: ReadonlyArray<{ value: 2000 | 4000 | 5000; label: string }> = [
  { value: 2000, label: 'Fast 2.0s' },
  { value: 4000, label: 'Classic 4.0s' },
  { value: 5000, label: 'Tactical 5.0s' },
];
const RACE_TRACK_IDS: readonly RaceTrackId[] = [
  'speedway',
  'canyon_hairpin',
  'technical_gp',
  'serpent_circuit',
];
const RACE_HANDLING_IDS: readonly RaceHandlingPreset[] = ['formula', 'balanced', 'rally'];
const SCORE_LIMIT_OPTIONS: readonly number[] = [5, 7];
const SOCCER_GOAL_SIZE_OPTIONS: ReadonlyArray<{ value: SoccerGoalSize; label: string }> = [
  { value: 'big', label: 'Big Goals' },
  { value: 'small', label: 'Small Goals' },
];
const RACE_LAP_OPTIONS: readonly number[] = [3, 5];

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
      <defs>
        <linearGradient id="emblem-fire" x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F97316" />
          <stop offset="48%" stopColor="#DC2626" />
          <stop offset="100%" stopColor="#7F1D1D" />
        </linearGradient>
        <linearGradient id="emblem-rim" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#451A03" stopOpacity="0.8" />
        </linearGradient>
      </defs>

      {/* Outer dark charcoal tile + fiery orange-red face */}
      <rect x="3" y="3" width="114" height="114" rx="26" fill="#1C1917" stroke="url(#emblem-rim)" strokeWidth="2.5" />
      <rect x="8" y="8" width="104" height="104" rx="21" fill="url(#emblem-fire)" />
      <path d="M29 10H91C99 10 106 14 109 21C94 14 26 14 11 21C14 14 21 10 29 10Z" fill="#FDE68A" fillOpacity="0.22" />

      {/* Subtle quadrant dividers */}
      <line x1="60" y1="14" x2="60" y2="106" stroke="#1C1917" strokeOpacity="0.22" strokeWidth="1.5" />
      <line x1="14" y1="60" x2="106" y2="60" stroke="#1C1917" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Top-Left: Yellow top-down tank */}
      <g transform="translate(34 34) rotate(32)">
        <rect x="-15" y="-12" width="30" height="5" rx="2" fill="#292524" />
        <rect x="-15" y="7" width="30" height="5" rx="2" fill="#292524" />
        <rect x="-13" y="-9" width="26" height="18" rx="4" fill="#FACC15" stroke="#713F12" strokeWidth="1.5" />
        <rect x="4" y="-2.5" width="17" height="5" rx="2" fill="#EAB308" stroke="#713F12" strokeWidth="1.2" />
        <circle cx="-1" cy="0" r="7" fill="#FEF08A" stroke="#713F12" strokeWidth="1.5" />
      </g>

      {/* Top-Right: Black & white soccer ball */}
      <g transform="translate(86 34)">
        <circle cx="0" cy="0" r="15.5" fill="#FAFAF9" stroke="#1C1917" strokeWidth="2" />
        <polygon points="0,-6 5.8,-1.8 3.6,5 -3.6,5 -5.8,-1.8" fill="#1C1917" />
        <path
          d="M0,-6 V-15.2 M5.8,-1.8 L14.5,-4.8 M3.6,5 L9.2,12.5 M-3.6,5 L-9.2,12.5 M-5.8,-1.8 L-14.5,-4.8"
          stroke="#1C1917"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>

      {/* Bottom-Left: Red top-down sports car */}
      <g transform="translate(35 85) rotate(-32)">
        <rect x="-13" y="-11" width="7" height="4" rx="1.5" fill="#1C1917" />
        <rect x="6" y="-11" width="7" height="4" rx="1.5" fill="#1C1917" />
        <rect x="-13" y="7" width="7" height="4" rx="1.5" fill="#1C1917" />
        <rect x="6" y="7" width="7" height="4" rx="1.5" fill="#1C1917" />
        <rect x="-16" y="-8" width="32" height="16" rx="6" fill="#EF4444" stroke="#450A0A" strokeWidth="1.5" />
        <rect x="-15" y="-1.8" width="30" height="3.6" rx="1" fill="#F5F5F4" fillOpacity="0.9" />
        <rect x="-5" y="-5.5" width="12" height="11" rx="3" fill="#292524" />
        <rect x="-2" y="-4" width="6" height="8" rx="1.5" fill="#DC2626" />
      </g>

      {/* Bottom-Right: Crisp white 2-4 badge */}
      <g transform="translate(86 86)">
        <rect x="-19" y="-13" width="38" height="26" rx="7" fill="#1C1917" fillOpacity="0.45" />
        <text
          x="0"
          y="6.5"
          textAnchor="middle"
          fill="#FFFFFF"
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

function ModeIcon({ mode, className }: { mode: GameModeId; className?: string }): JSX.Element {
  if (mode === 'tank') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={className}>
        <rect x="4" y="11" width="16" height="7" rx="2" />
        <path d="M8 11V8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3" />
        <path d="M16 8h6" strokeLinecap="round" />
        <circle cx="7.5" cy="18" r="1.5" />
        <circle cx="12" cy="18" r="1.5" />
        <circle cx="16.5" cy="18" r="1.5" />
      </svg>
    );
  }
  if (mode === 'soccer') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={className}>
        <circle cx="12" cy="12" r="9" />
        <polygon points="12,7 16,10 14.5,15 9.5,15 8,10" />
        <path d="M12 3v4M20.5 9.5l-4.5.5M17.5 19l-3-4M6.5 19l3-4M3.5 9.5l4.5.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={className}>
      <path d="M4 21V4" strokeLinecap="round" />
      <path d="M4 5h12l-2 4 2 4H4" strokeLinejoin="round" />
      <path d="M9 5v8M13 5v8" strokeOpacity={0.6} />
    </svg>
  );
}

function ConnectionBadge({ connected }: { connected: boolean }): JSX.Element {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold tracking-wider uppercase ${
        connected
          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
          : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
        }`}
      />
      {connected ? 'Online' : 'Connecting'}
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
      className="flex items-center justify-between gap-3 rounded-xl border border-red-500/50 bg-red-950/75 px-4 py-3 text-sm font-medium text-red-100 shadow-lg"
    >
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500 text-xs font-black text-stone-950">
          !
        </span>
        <span>{error}</span>
      </div>
      <button
        type="button"
        onClick={onClearError}
        aria-label="Dismiss error"
        className="rounded-lg px-2 py-1 text-xs font-bold text-red-200 transition hover:bg-red-900/70 hover:text-white cursor-pointer active:scale-[0.98]"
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
}: {
  label: string;
  options: ReadonlyArray<SettingOption<T>>;
  selectedValue: T;
  isHost: boolean;
  onSelect: (value: T) => void;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-bold tracking-wider text-stone-400 uppercase">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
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
              className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-[transform,background-color,border-color,color] duration-150 ${
                active
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)]'
                  : 'border-stone-700/90 bg-[#171514] text-stone-300'
              } ${
                isHost
                  ? 'cursor-pointer hover:border-stone-500 hover:text-white active:scale-[0.98]'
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

export function LobbyScreen({
  room,
  localPlayerId,
  connected,
  error,
  onClearError,
  onLeaveRoom,
}: LobbyScreenProps): JSX.Element {
  const [name, setName] = useState<string>(getInitialName);
  const [joinCode, setJoinCode] = useState<string>(getInitialRoomCode);
  const [copied, setCopied] = useState(false);

  const handleNameChange = (value: string): void => {
    setName(value);
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, value);
    } catch {
      // Ignore storage errors
    }
  };

  const handleCreateRoom = (): void => {
    const cleanName = sanitizeName(name);
    handleNameChange(cleanName);
    socketClient.createRoom(cleanName);
  };

  const handleJoinRoom = (e?: FormEvent): void => {
    e?.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      return;
    }
    const cleanName = sanitizeName(name);
    handleNameChange(cleanName);
    socketClient.joinRoom(cleanCode, cleanName);
  };

  if (room === null) {
    const cleanJoinCode = joinCode.trim().toUpperCase();
    const canJoin = connected && cleanJoinCode.length === 4;

    return (
      <div className="lobby-asphalt-bg h-full w-full overflow-y-auto px-4 py-6 sm:px-6 sm:py-10">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <header className="flex flex-col items-center gap-3 text-center">
            <ActionEmblem className="h-20 w-20 drop-shadow-[0_10px_24px_rgba(0,0,0,0.6)] sm:h-24 sm:w-24" />
            <ConnectionBadge connected={connected} />
            <div>
              <h1 className="text-3xl font-black tracking-tight text-stone-50 sm:text-5xl">
                ACTION <span className="text-amber-400">2-4</span> PLAYERS
              </h1>
              <p className="mt-1 text-xs font-extrabold tracking-[0.2em] text-orange-400 uppercase sm:text-sm">
                Online Browser Edition
              </p>
            </div>
            <p className="max-w-md text-sm text-stone-400">
              Tank duels, slingshot flick soccer, and top-down racing for 2 to 4 players.
            </p>
          </header>

          <ErrorBanner error={error} onClearError={onClearError} />

          <section className="rounded-2xl border border-stone-800 bg-[#1E1B18] p-5 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            <label
              htmlFor="player-name-input"
              className="mb-2 block text-xs font-bold tracking-wider text-stone-400 uppercase"
            >
              Player Name
            </label>
            <input
              id="player-name-input"
              type="text"
              value={name}
              maxLength={16}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Player"
              className="w-full rounded-xl border border-stone-700 bg-[#141210] px-4 py-3 text-base font-bold text-stone-100 placeholder-stone-500 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/25"
            />
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-800 bg-[#1E1B18] p-5 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)]">
              <div>
                <h2 className="text-lg font-extrabold text-stone-100">Host a Match</h2>
                <p className="mt-1 text-sm text-stone-400">
                  Open a private room, pick a mode, and invite friends or bots.
                </p>
              </div>
              <button
                type="button"
                disabled={!connected}
                onClick={handleCreateRoom}
                className="w-full rounded-xl bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 px-5 py-3.5 text-base font-black tracking-wide text-stone-950 uppercase shadow-[0_6px_20px_rgba(234,88,12,0.35),inset_0_1px_0_0_rgba(255,255,255,0.35)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Create Room
              </button>
            </section>

            <form
              onSubmit={handleJoinRoom}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-800 bg-[#1E1B18] p-5 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)]"
            >
              <div>
                <h2 className="text-lg font-extrabold text-stone-100">Join Room</h2>
                <p className="mt-1 text-sm text-stone-400">
                  Enter the 4-letter code shared by the host.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  maxLength={4}
                  onChange={(e) =>
                    setJoinCode(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
                    )
                  }
                  placeholder="ABCD"
                  aria-label="4-letter room code"
                  className="w-full min-w-0 rounded-xl border border-stone-700 bg-[#141210] px-3 py-3 text-center font-mono text-xl font-black tracking-[0.25em] text-amber-400 uppercase placeholder-stone-600 outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-500/25 tabular-nums"
                />
                <button
                  type="submit"
                  disabled={!canJoin}
                  className="shrink-0 rounded-xl bg-red-600 px-5 py-3 text-base font-black tracking-wide text-white uppercase shadow-[inset_0_1px_0_0_rgba(255,255,255,0.2)] transition-[transform,background-color] duration-150 hover:bg-red-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  Join
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const settings = room.settings ?? DEFAULT_ROOM_SETTINGS;
  const isHost = localPlayerId !== null && room.hostId === localPlayerId;
  const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
  const inviteUrl = `${window.location.origin}/?room=${room.code}`;
  const slots: Array<0 | 1 | 2 | 3> = [0, 1, 2, 3];
  const canStart = connected && room.players.length >= MIN_PLAYERS;
  const showTeamBadges =
    room.mode === 'soccer' || (room.mode === 'tank' && settings.tankTeamMode);

  const modeCards: ReadonlyArray<{
    id: GameModeId;
    title: string;
    subtitle: string;
    accentBorder: string;
    accentBg: string;
    accentText: string;
  }> = [
    {
      id: 'tank',
      title: 'Tank Fight',
      subtitle: `Last tank standing across 7 maps (Scorelimit ${settings.tankWinScore}, ${
        settings.tankTeamMode ? 'Teams' : 'FFA'
      }).`,
      accentBorder: 'border-red-500',
      accentBg: 'bg-red-500/12',
      accentText: 'text-red-400',
    },
    {
      id: 'soccer',
      title: 'Tablet Soccer',
      subtitle: `Slingshot flick soccer on turf & wood pitch (Scorelimit ${settings.soccerWinScore}, Red vs Blue).`,
      accentBorder: 'border-emerald-500',
      accentBg: 'bg-emerald-500/12',
      accentText: 'text-emerald-400',
    },
    {
      id: 'race',
      title: 'Car Race',
      subtitle: `${settings.raceTotalLaps}-lap top-down racing with customizable speed & grip across 4 tracks.`,
      accentBorder: 'border-amber-400',
      accentBg: 'bg-amber-500/12',
      accentText: 'text-amber-300',
    },
  ];

  const handleCopyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = inviteUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  return (
    <div className="lobby-asphalt-bg h-full w-full overflow-y-auto px-4 py-2.5 sm:px-6 sm:py-3">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <ActionEmblem className="h-8 w-8" />
            <span className="text-lg font-black tracking-tight text-stone-100 sm:text-xl">
              ACTION <span className="text-amber-400">2-4</span> PLAYERS
            </span>
            <ConnectionBadge connected={connected} />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold tracking-wider text-stone-400 uppercase tabular-nums">
              {room.players.length} / {MAX_PLAYERS} Players
            </span>
            <button
              type="button"
              onClick={() => (onLeaveRoom ? onLeaveRoom() : socketClient.leaveRoom())}
              className="rounded-lg border border-stone-700 bg-[#1E1B18] px-3 py-1 text-xs font-bold text-stone-300 transition-[transform,border-color,background-color,color] duration-150 hover:border-red-500/70 hover:bg-red-950/50 hover:text-red-200 active:scale-[0.98] cursor-pointer"
            >
              Leave Room
            </button>
          </div>
        </div>

        <ErrorBanner error={error} onClearError={onClearError} />

        {/* Room Code & QR Invite Header */}
        <section className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-stone-800 bg-[#1E1B18] p-3 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:flex-row sm:px-4 sm:py-2.5">
          <div className="flex flex-col items-center text-center sm:items-start sm:text-left">
            <span className="text-[11px] font-bold tracking-widest text-stone-400 uppercase">
              Room Code
            </span>
            <div className="mt-0.5 font-mono text-4xl font-black tracking-[0.2em] text-amber-400 tabular-nums sm:text-5xl">
              {room.code}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <button
                type="button"
                onClick={handleCopyLink}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-[transform,background-color,border-color] duration-150 active:scale-[0.98] cursor-pointer ${
                  copied
                    ? 'bg-emerald-500 text-stone-950'
                    : 'border border-stone-700 bg-stone-800 text-stone-100 hover:border-amber-500 hover:bg-stone-700'
                }`}
              >
                {copied ? 'Copied!' : 'Copy Link'}
              </button>
              <span className="max-w-[260px] truncate text-xs text-stone-400">
                {inviteUrl}
              </span>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1">
            <div className="rounded-xl bg-white p-1.5 shadow-md">
              <QRCodeSVG
                value={inviteUrl}
                size={76}
                bgColor="#FFFFFF"
                fgColor="#171514"
                level="M"
              />
            </div>
            <span className="text-[10px] font-bold tracking-wider text-stone-400 uppercase">
              Scan to Join
            </span>
          </div>
        </section>

        {/* Mode Selector */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-widest text-stone-400 uppercase">
              Game Mode
            </h2>
            {!isHost && (
              <span className="text-xs font-medium text-stone-400">
                Host selects the mode
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {modeCards.map((card) => {
              const selected = room.mode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={!isHost}
                  onClick={() => {
                    if (isHost) {
                      socketClient.selectMode(card.id);
                    }
                  }}
                  className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3 text-left transition-[transform,border-color,background-color] duration-150 ${
                    selected
                      ? `${card.accentBorder} ${card.accentBg} shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_0_0_rgba(255,255,255,0.06)]`
                      : 'border-stone-800 bg-[#1E1B18]'
                  } ${
                    isHost
                      ? 'cursor-pointer hover:border-stone-600 active:scale-[0.99]'
                      : 'cursor-default opacity-95'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <ModeIcon
                      mode={card.id}
                      className={`h-5 w-5 ${selected ? card.accentText : 'text-stone-400'}`}
                    />
                    {selected && (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-black tracking-wider uppercase ${card.accentBg} ${card.accentText} ${card.accentBorder}`}
                      >
                        Selected
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-stone-100 sm:text-base">{card.title}</div>
                    <p className="mt-0.5 text-xs leading-snug text-stone-300">
                      {card.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Mode Settings Panel */}
        <section className="flex flex-col gap-2.5 rounded-2xl border border-stone-800 bg-[#1E1B18] p-3 shadow-[0_12px_32px_rgba(0,0,0,0.4),inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:px-4 sm:py-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-widest text-stone-400 uppercase">
              Match Settings
            </h2>
            {!isHost && (
              <span className="text-xs font-medium text-stone-400">
                Host adjusts settings
              </span>
            )}
          </div>

          {room.mode === 'tank' && (
            <div className="flex flex-col gap-2.5">
              <div>
                <SettingPillGroup
                  label="Arena Map"
                  options={TANK_MAP_IDS.map((id) => ({
                    value: id,
                    label: TANK_MAPS[id].name,
                  }))}
                  selectedValue={settings.tankMap}
                  isHost={isHost}
                  onSelect={(tankMap) => socketClient.updateSettings({ tankMap })}
                />
                <p className="mt-1 text-xs text-stone-400">
                  {TANK_MAPS[settings.tankMap]?.description}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 border-t border-stone-800/80 pt-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <SettingPillGroup
                  label="Match Format"
                  options={[
                    { value: false, label: 'Free-for-All' },
                    { value: true, label: '2v2 Teams (Red vs Blue)' },
                  ]}
                  selectedValue={settings.tankTeamMode}
                  isHost={isHost}
                  onSelect={(tankTeamMode) => socketClient.updateSettings({ tankTeamMode })}
                />

                <SettingPillGroup
                  label="Score Limit"
                  options={SCORE_LIMIT_OPTIONS.map((score) => ({
                    value: score,
                    label: `First to ${score}`,
                  }))}
                  selectedValue={settings.tankWinScore}
                  isHost={isHost}
                  onSelect={(tankWinScore) => socketClient.updateSettings({ tankWinScore })}
                />

                <SettingPillGroup
                  label="Cannon Reload"
                  options={TANK_RELOAD_OPTIONS}
                  selectedValue={settings.tankReloadMs}
                  isHost={isHost}
                  onSelect={(tankReloadMs) => socketClient.updateSettings({ tankReloadMs })}
                />
              </div>
            </div>
          )}

          {room.mode === 'soccer' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <SettingPillGroup
                label="Score Limit"
                options={SCORE_LIMIT_OPTIONS.map((score) => ({
                  value: score,
                  label: `Scorelimit ${score}`,
                }))}
                selectedValue={settings.soccerWinScore}
                isHost={isHost}
                onSelect={(soccerWinScore) => socketClient.updateSettings({ soccerWinScore })}
              />
              <SettingPillGroup
                label="Goal Size"
                options={SOCCER_GOAL_SIZE_OPTIONS}
                selectedValue={settings.soccerGoalSize ?? 'big'}
                isHost={isHost}
                onSelect={(soccerGoalSize) => socketClient.updateSettings({ soccerGoalSize })}
              />
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold tracking-wider text-stone-400 uppercase">
                  Teams
                </span>
                <div className="flex items-center gap-3 rounded-lg border border-stone-800 bg-[#171514] px-3 py-1 text-xs font-bold">
                  <span className="flex items-center gap-1.5 text-red-400">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />
                    Red Team
                  </span>
                  <span className="text-stone-500">vs</span>
                  <span className="flex items-center gap-1.5 text-blue-400">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                    Blue Team
                  </span>
                </div>
              </div>
            </div>
          )}

          {room.mode === 'race' && (
            <div className="flex flex-col gap-2.5">
              <div>
                <SettingPillGroup
                  label="Circuit Track"
                  options={RACE_TRACK_IDS.map((id) => ({
                    value: id,
                    label: RACE_TRACKS[id].name,
                  }))}
                  selectedValue={settings.raceTrack}
                  isHost={isHost}
                  onSelect={(raceTrack) => socketClient.updateSettings({ raceTrack })}
                />
                <p className="mt-1 text-xs text-stone-400">
                  {RACE_TRACKS[settings.raceTrack]?.description}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 border-t border-stone-800/80 pt-2.5 sm:grid-cols-2">
                <div>
                  <SettingPillGroup
                    label="Car Handling & Speed"
                    options={RACE_HANDLING_IDS.map((id) => ({
                      value: id,
                      label: RACE_HANDLING_CONFIG[id].label,
                    }))}
                    selectedValue={settings.raceHandling}
                    isHost={isHost}
                    onSelect={(raceHandling) => socketClient.updateSettings({ raceHandling })}
                  />
                  <p className="mt-1 text-xs text-stone-400">
                    {RACE_HANDLING_CONFIG[settings.raceHandling]?.description}
                  </p>
                </div>

                <SettingPillGroup
                  label="Race Distance"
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

        {/* 4 Player Slots */}
        <section className="flex flex-col gap-1.5">
          <h2 className="text-xs font-bold tracking-widest text-stone-400 uppercase">
            Players
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {slots.map((slot) => {
              const player = room.players.find((p) => p.slot === slot);
              const color = player?.color ?? PLAYER_COLORS[slot];

              if (!player) {
                return (
                  <div
                    key={slot}
                    className="flex items-center justify-between rounded-xl border border-dashed border-stone-800 bg-[#1A1715] px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="h-3.5 w-3.5 rounded-full opacity-35"
                        style={{ backgroundColor: color }}
                      />
                      <span className="text-sm font-semibold text-stone-500">
                        Slot {slot + 1} — Open
                      </span>
                    </div>
                  </div>
                );
              }

              const isPlayerHost = player.id === room.hostId;
              const isLocal = player.id === localPlayerId;
              const isReady = player.ready || isPlayerHost || Boolean(player.isBot);

              return (
                <div
                  key={player.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                    isLocal
                      ? 'border-amber-500/60 bg-[#231F1B]'
                      : 'border-stone-800 bg-[#1E1B18]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/20"
                      style={{ backgroundColor: color }}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-extrabold text-stone-100">
                          {player.name}
                        </span>
                        {isLocal && (
                          <span className="text-xs font-semibold text-amber-400">(You)</span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        {isPlayerHost && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black tracking-wider text-amber-300 uppercase">
                            HOST
                          </span>
                        )}
                        {player.isBot && (
                          <span className="rounded bg-stone-700/80 px-1.5 py-0.5 text-[10px] font-black tracking-wider text-stone-200 uppercase">
                            BOT
                          </span>
                        )}
                        {showTeamBadges && (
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
                    </div>
                  </div>

                  <div className="shrink-0">
                    {isReady ? (
                      <span
                        title="Ready"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400"
                      >
                        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                          <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42-.003l-3.75-3.78a1 1 0 1 1 1.42-1.41l3.04 3.065 6.54-6.58a1 1 0 0 1 1.414-.006Z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-stone-500 uppercase">Waiting</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Actions Footer */}
        <footer className="flex flex-col gap-2.5 rounded-2xl border border-stone-800 bg-[#1E1B18] px-4 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:flex-row sm:items-center sm:justify-between">
          {isHost ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!connected || room.players.length >= MAX_PLAYERS}
                  onClick={() => socketClient.addBot()}
                  className="rounded-xl border border-stone-700 bg-stone-800 px-4 py-2.5 text-sm font-extrabold text-stone-100 transition-[transform,border-color,background-color] duration-150 hover:border-amber-500 hover:bg-stone-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  + Add Bot
                </button>
                {!canStart && (
                  <span className="text-xs font-medium text-stone-400">
                    Need at least {MIN_PLAYERS} players or add a bot to start.
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={!connected}
                onClick={() => socketClient.startGame()}
                className="rounded-xl bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 px-7 py-2.5 text-base font-black tracking-wider text-stone-950 uppercase shadow-[0_6px_20px_rgba(234,88,12,0.35),inset_0_1px_0_0_rgba(255,255,255,0.35)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                START MATCH
              </button>
            </>
          ) : (
            <>
              <span className="text-sm font-medium text-stone-400">
                Waiting for host to start the match...
              </span>
              <button
                type="button"
                disabled={!connected}
                onClick={() => socketClient.toggleReady()}
                className={`rounded-xl px-7 py-2.5 text-base font-black tracking-wider uppercase shadow-lg transition-[transform,background-color,border-color] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                  localPlayer?.ready
                    ? 'border border-emerald-500/60 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'bg-gradient-to-b from-amber-400 to-orange-500 text-stone-950 hover:brightness-110'
                }`}
              >
                {localPlayer?.ready ? 'UNREADY' : 'READY'}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
