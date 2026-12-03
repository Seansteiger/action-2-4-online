import { useEffect } from 'react';
import {
  PLAYER_COLOR_NAMES,
  PLAYER_COLORS,
  TANK_ACCENT_HEX,
  TANK_ACCENT_IDS,
  TANK_HULL_STYLES,
  TANK_PATTERN_STYLES,
  TANK_TURRET_STYLES,
  type TankAccentId,
  type TankCustomization,
} from '@action24/shared';
import { TankIcon } from './TankIcon';

export interface TankCustomizerModalProps {
  open: boolean;
  onClose: () => void;
  color: string;
  customization: TankCustomization;
  takenColors?: ReadonlySet<string>;
  colorLockedReason?: string;
  onSelectColor: (hex: string) => void;
  onChangeCustomization: (next: TankCustomization) => void;
}

export const TANK_HULL_LABELS: Record<TankCustomization['hull'], string> = {
  standard: 'Classic',
  heavy: 'Armored',
  sleek: 'Viper',
  compact: 'Scout',
};

export const TANK_TURRET_LABELS: Record<TankCustomization['turret'], string> = {
  classic: 'Standard',
  twin: 'Twin-Rail',
  sniper: 'Long Rail',
  hex: 'Stealth Hex',
};

export const TANK_PATTERN_LABELS: Record<TankCustomization['pattern'], string> = {
  solid: 'Clean',
  stripes: 'Racing',
  camo: 'Camo',
  chevron: 'Hazard',
};

export const TANK_ACCENT_LABELS: Record<TankAccentId, string> = {
  match: 'Auto',
  gold: 'Gold',
  white: 'White',
  obsidian: 'Obsidian',
  cyan: 'Cyan',
  crimson: 'Crimson',
  lime: 'Lime',
};

export function getTankBuildSummary(customization: TankCustomization): string {
  const hull = TANK_HULL_LABELS[customization.hull] ?? customization.hull;
  const turret = TANK_TURRET_LABELS[customization.turret] ?? customization.turret;
  const pattern = TANK_PATTERN_LABELS[customization.pattern] ?? customization.pattern;
  return `${hull} · ${turret} · ${pattern}`;
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function ShuffleIcon({ className }: { className?: string }): JSX.Element {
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
      <path d="M16 3h5v5" />
      <path d="M4 20 21 3" />
      <path d="M21 16v5h-5" />
      <path d="M15 15 21 21" />
      <path d="M4 4l5 5" />
    </svg>
  );
}

interface OptionPillGroupProps<T extends string> {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  selected: T;
  onSelect: (value: T) => void;
  getDotColor?: (value: T) => string;
}

function OptionPillGroup<T extends string>({
  label,
  options,
  labels,
  selected,
  onSelect,
  getDotColor,
}: OptionPillGroupProps<T>): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-[#A8A29E]">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((value) => {
          const active = value === selected;
          const dotColor = getDotColor ? getDotColor(value) : undefined;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                if (!active) {
                  onSelect(value);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-xs font-semibold transition-[transform,background-color,border-color,color] duration-150 cursor-pointer active:scale-[0.97] ${
                active
                  ? 'border-[#D97706] bg-[#2C2925] text-[#F5F5F4] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]'
                  : 'border-[#3A3631] bg-[#181715] text-[#A8A29E] hover:border-[#575049] hover:text-[#F5F5F4]'
              }`}
            >
              {dotColor && (
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                  style={{ backgroundColor: dotColor }}
                />
              )}
              <span>{labels[value]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function TankCustomizerModal({
  open,
  onClose,
  color,
  customization,
  takenColors,
  colorLockedReason,
  onSelectColor,
  onChangeCustomization,
}: TankCustomizerModalProps): JSX.Element | null {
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

  const colorName = PLAYER_COLOR_NAMES[color] ?? color;
  const buildSummary = getTankBuildSummary(customization);
  const accentLabel = TANK_ACCENT_LABELS[customization.accent] ?? customization.accent;
  const accentDotColor =
    customization.accent === 'match'
      ? color
      : TANK_ACCENT_HEX[customization.accent];
  const colorLocked = Boolean(colorLockedReason);

  const handleRandomize = (): void => {
    if (!colorLocked) {
      const unlocked = PLAYER_COLORS.filter((hex) => !takenColors?.has(hex));
      if (unlocked.length > 0) {
        const pool = unlocked.length > 1 ? unlocked.filter((hex) => hex !== color) : unlocked;
        onSelectColor(pickRandom(pool));
      }
    }
    onChangeCustomization({
      hull: pickRandom(TANK_HULL_STYLES),
      turret: pickRandom(TANK_TURRET_STYLES),
      pattern: pickRandom(TANK_PATTERN_STYLES),
      accent: pickRandom(TANK_ACCENT_IDS),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181715]/80 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tank-customizer-title"
        onClick={(event) => event.stopPropagation()}
        className="animate-modal-enter max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-[20px] border border-[#3A3631] bg-[#22201D] p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-5"
      >
        <div className="flex items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <h2
              id="tank-customizer-title"
              className="text-lg font-bold text-[#F5F5F4]"
            >
              Tank Garage
            </h2>
            <span className="rounded-md bg-[#2C2925] px-2 py-0.5 text-[11px] font-semibold text-[#A8A29E]">
              Custom Loadout
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tank customizer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[12px] bg-[#2C2925] text-lg leading-none text-[#A8A29E] transition-[transform,background-color] duration-150 hover:bg-[#3A3631] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
          >
            ×
          </button>
        </div>

        <div className="flex flex-col gap-4 border-t border-[#3A3631] pt-3.5">
          {/* Live Tank Showcase */}
          <div
            className="relative flex flex-col items-center justify-between gap-3 rounded-[16px] border border-[#3A3631] p-3.5 sm:flex-row sm:px-4 sm:py-3.5"
            style={{
              backgroundColor: '#191714',
              backgroundImage:
                'radial-gradient(circle at 30% 50%, rgba(217, 119, 6, 0.11), transparent 65%), linear-gradient(to right, rgba(245, 245, 244, 0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(245, 245, 244, 0.04) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 18px 18px, 18px 18px',
            }}
          >
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-[12px] border border-[#3A3631]/70 bg-[#181715]/70">
                <TankIcon
                  color={color}
                  customization={customization}
                  className="h-20 w-32 drop-shadow-lg"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 rounded-full border border-white/25"
                    style={{ backgroundColor: color }}
                  />
                  <span className="text-sm font-bold text-[#F5F5F4]">
                    {colorLocked ? 'Team Color' : colorName}
                  </span>
                </div>
                <span className="text-xs font-medium text-[#D6D3D1]">
                  {buildSummary}
                </span>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#A8A29E]">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full border border-white/25"
                    style={{ backgroundColor: accentDotColor }}
                  />
                  <span>{accentLabel} Trim</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRandomize}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-[#3A3631] bg-[#2C2925] px-3 py-2 text-xs font-bold text-[#F5F5F4] transition-[transform,background-color,border-color] duration-150 hover:border-[#D97706]/70 hover:bg-[#3A3631] active:scale-[0.97] cursor-pointer"
            >
              <ShuffleIcon className="h-3.5 w-3.5 text-[#D97706]" />
              <span>Randomize</span>
            </button>
          </div>

          {/* 20-Color Palette Grid */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#A8A29E]">
                Primary Color
              </span>
              <span className="text-[11px] font-semibold text-[#D6D3D1]">
                {colorLocked ? 'Team Locked' : colorName}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="Primary Color"
              className="grid grid-cols-5 gap-2 sm:grid-cols-10"
            >
              {PLAYER_COLORS.map((hex) => {
                const isSelected = !colorLocked && hex === color;
                const isTaken = Boolean(takenColors?.has(hex));
                const disabled = colorLocked || isTaken;
                const name = PLAYER_COLOR_NAMES[hex] ?? hex;

                return (
                  <button
                    key={hex}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={isTaken ? `${name} (Taken)` : name}
                    title={name}
                    disabled={disabled}
                    onClick={() => {
                      if (!disabled) {
                        onSelectColor(hex);
                      }
                    }}
                    className={`group relative flex h-9 items-center justify-center rounded-[10px] border transition-[transform,background-color,border-color,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F5F4] focus-visible:ring-offset-2 focus-visible:ring-offset-[#22201D] ${
                      isSelected
                        ? 'border-[#F5F5F4] bg-[#2C2925] ring-1 ring-[#F5F5F4]'
                        : 'border-[#3A3631] bg-[#181715]'
                    } ${
                      isTaken
                        ? 'cursor-not-allowed opacity-25'
                        : colorLocked
                          ? 'cursor-not-allowed opacity-40'
                          : 'cursor-pointer hover:border-[#78716C] hover:bg-[#22201D] active:scale-[0.95]'
                    }`}
                  >
                    <span
                      className="flex h-5 w-5 items-center justify-center rounded-full border border-black/35 shadow-sm transition-transform duration-150 group-hover:scale-105"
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
                    </span>
                  </button>
                );
              })}
            </div>

            {colorLockedReason && (
              <p className="text-[11px] font-medium text-amber-300/90">
                {colorLockedReason}
              </p>
            )}
          </div>

          {/* 4 Customization Pill Groups */}
          <div className="flex flex-col gap-3 border-t border-[#3A3631] pt-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <OptionPillGroup
                label="Chassis"
                options={TANK_HULL_STYLES}
                labels={TANK_HULL_LABELS}
                selected={customization.hull}
                onSelect={(hull) =>
                  onChangeCustomization({ ...customization, hull })
                }
              />

              <OptionPillGroup
                label="Turret"
                options={TANK_TURRET_STYLES}
                labels={TANK_TURRET_LABELS}
                selected={customization.turret}
                onSelect={(turret) =>
                  onChangeCustomization({ ...customization, turret })
                }
              />
            </div>

            <OptionPillGroup
              label="Paint"
              options={TANK_PATTERN_STYLES}
              labels={TANK_PATTERN_LABELS}
              selected={customization.pattern}
              onSelect={(pattern) =>
                onChangeCustomization({ ...customization, pattern })
              }
            />

            <OptionPillGroup
              label="Trim Accent"
              options={TANK_ACCENT_IDS}
              labels={TANK_ACCENT_LABELS}
              selected={customization.accent}
              getDotColor={(id) =>
                id === 'match' ? color : TANK_ACCENT_HEX[id]
              }
              onSelect={(accent) =>
                onChangeCustomization({ ...customization, accent })
              }
            />
          </div>

          <div className="flex justify-end border-t border-[#3A3631] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-[12px] bg-[#D97706] px-6 py-2.5 text-sm font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] cursor-pointer sm:w-auto"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
