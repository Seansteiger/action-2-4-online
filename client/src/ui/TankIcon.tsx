import { useId } from 'react';
import {
  DEFAULT_TANK_CUSTOMIZATION,
  TANK_ACCENT_HEX,
  type TankCustomization,
  type TankHullStyle,
} from '@action24/shared';

export interface TankIconProps {
  color: string;
  customization?: Partial<TankCustomization>;
  className?: string;
}

const SLEEK_HULL_POINTS = '6.5,9 9.5,6.8 30,7.5 42.5,14.5 42.5,21.5 30,28.5 9.5,29.2 6.5,27';
const COMPACT_HULL_POINTS = '11,7 31,7 35.5,11.5 35.5,24.5 31,29 11,29 7.5,25.5 7.5,10.5';

function renderHullShape(
  hull: TankHullStyle,
  props: {
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    dx?: number;
    dy?: number;
  }
): JSX.Element {
  const { fill, stroke, strokeWidth, dx = 0, dy = 0 } = props;
  const transform = dx !== 0 || dy !== 0 ? `translate(${dx}, ${dy})` : undefined;

  switch (hull) {
    case 'heavy':
      return (
        <rect
          x="6"
          y="6"
          width="34.5"
          height="24"
          rx="3"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          transform={transform}
        />
      );
    case 'sleek':
      return (
        <polygon
          points={SLEEK_HULL_POINTS}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          transform={transform}
        />
      );
    case 'compact':
      return (
        <polygon
          points={COMPACT_HULL_POINTS}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          transform={transform}
        />
      );
    case 'standard':
    default:
      return (
        <rect
          x="6.5"
          y="7.5"
          width="33"
          height="21"
          rx="4.5"
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          transform={transform}
        />
      );
  }
}

export function TankIcon({
  color,
  customization,
  className = 'h-6 w-9',
}: TankIconProps): JSX.Element {
  const rawId = useId();
  const hullClipId = `tank-hull-${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  const custom: TankCustomization = {
    hull: customization?.hull ?? DEFAULT_TANK_CUSTOMIZATION.hull,
    turret: customization?.turret ?? DEFAULT_TANK_CUSTOMIZATION.turret,
    pattern: customization?.pattern ?? DEFAULT_TANK_CUSTOMIZATION.pattern,
    accent: customization?.accent ?? DEFAULT_TANK_CUSTOMIZATION.accent,
  };

  const accentHex = custom.accent === 'match' ? null : TANK_ACCENT_HEX[custom.accent];
  const isMatchAccent = accentHex === null;
  const patternAccent = accentHex ?? 'rgba(255, 255, 255, 0.45)';
  const hatchFill = isMatchAccent ? 'rgba(0, 0, 0, 0.28)' : 'rgba(0, 0, 0, 0.28)';
  const hatchStroke = accentHex ?? 'rgba(255, 255, 255, 0.35)';
  const collarAccent = accentHex ?? color;

  const isCompact = custom.hull === 'compact';
  const isHeavy = custom.hull === 'heavy';
  const isSleek = custom.hull === 'sleek';

  const treadX = isCompact ? 4.5 : isSleek ? 5.5 : 5;
  const treadW = isCompact ? 36.5 : isSleek ? 34 : 36;
  const treadH = isCompact ? 7 : isSleek ? 6 : 6.5;
  const topTreadY = isCompact ? 3 : isSleek ? 4 : 3.5;
  const botTreadY = isCompact ? 26 : isSleek ? 26 : 26;

  return (
    <svg
      viewBox="0 0 56 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <clipPath id={hullClipId}>{renderHullShape(custom.hull, {})}</clipPath>
      </defs>

      {/* Ground contact shadow */}
      {renderHullShape(custom.hull, {
        fill: 'rgba(0, 0, 0, 0.32)',
        dx: 1.5,
        dy: 2.2,
      })}
      <rect x="28" y="16.5" width="23.5" height="5" rx="2" fill="rgba(0, 0, 0, 0.24)" />

      {/* Top caterpillar tread */}
      <rect
        x={treadX}
        y={topTreadY}
        width={treadW}
        height={treadH}
        rx="2.2"
        fill="#27272A"
        stroke="#18181B"
        strokeWidth="1.4"
      />
      <path
        d={`M10 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}M15 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}M20 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}M25 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}M30 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}M35 ${topTreadY + 1.1}V${topTreadY + treadH - 1.1}`}
        stroke="#4B5563"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Bottom caterpillar tread */}
      <rect
        x={treadX}
        y={botTreadY}
        width={treadW}
        height={treadH}
        rx="2.2"
        fill="#27272A"
        stroke="#18181B"
        strokeWidth="1.4"
      />
      <path
        d={`M10 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}M15 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}M20 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}M25 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}M30 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}M35 ${botTreadY + 1.1}V${botTreadY + treadH - 1.1}`}
        stroke="#4B5563"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Armored hull base */}
      {renderHullShape(custom.hull, { fill: color })}

      {/* Hull pattern & lighting pass clipped cleanly inside hull shape */}
      <g clipPath={`url(#${hullClipId})`}>
        {custom.pattern === 'solid' && (
          <>
            <rect x="5" y="6" width="39" height="8" rx="2" fill="rgba(255, 255, 255, 0.22)" />
            <rect x="5" y="23.5" width="39" height="6" rx="1.5" fill="rgba(0, 0, 0, 0.16)" />
          </>
        )}

        {custom.pattern === 'stripes' && (
          <>
            <rect x="5" y="6" width="39" height="7" fill="rgba(255, 255, 255, 0.12)" />
            <rect x="5" y="13.2" width="39" height="3.2" fill={patternAccent} />
            <rect x="5" y="19.6" width="39" height="3.2" fill={patternAccent} />
            <rect x="5" y="24" width="39" height="6" fill="rgba(0, 0, 0, 0.16)" />
          </>
        )}

        {custom.pattern === 'camo' && (
          <>
            <path d="M6 6 H20 L17 15 L9 14 Z" fill="rgba(0, 0, 0, 0.26)" />
            <path d="M23 19 L37 16 L41 29 L25 30 Z" fill="rgba(0, 0, 0, 0.26)" />
            <path
              d="M14 21 L25 18 L22 29 L10 29 Z"
              fill={patternAccent}
              fillOpacity={isMatchAccent ? 1 : 0.72}
            />
            <path
              d="M27 7 L40 9 L36 17 L24 14 Z"
              fill={patternAccent}
              fillOpacity={isMatchAccent ? 1 : 0.72}
            />
            <rect x="5" y="6" width="39" height="6" fill="rgba(255, 255, 255, 0.10)" />
          </>
        )}

        {custom.pattern === 'chevron' && (
          <>
            <rect x="5" y="6" width="39" height="7" fill="rgba(255, 255, 255, 0.14)" />
            <path
              d="M24.5 11.5 L30.5 18 L24.5 24.5"
              stroke={patternAccent}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M31.5 11.5 L37.5 18 L31.5 24.5"
              stroke={patternAccent}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="5" y="24" width="39" height="6" fill="rgba(0, 0, 0, 0.14)" />
          </>
        )}

        {/* Heavy armored side skirt plates & bold front bumper */}
        {isHeavy && (
          <>
            <rect x="6" y="6" width="34.5" height="3.2" fill="rgba(0, 0, 0, 0.28)" />
            <rect x="6" y="26.8" width="34.5" height="3.2" fill="rgba(0, 0, 0, 0.28)" />
            <rect x="37.2" y="7" width="3.4" height="22" fill="rgba(15, 23, 42, 0.42)" />
          </>
        )}
      </g>

      {/* Hull outer silhouette stroke */}
      {renderHullShape(custom.hull, {
        stroke: 'rgba(15, 15, 15, 0.58)',
        strokeWidth: 1.6,
      })}

      {/* Hull surface details */}
      {custom.hull === 'standard' && (
        <>
          <rect x="9.5" y="12.5" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />
          <rect x="9.5" y="17" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />
          <rect x="9.5" y="21.5" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />
        </>
      )}

      {isHeavy && (
        <>
          <rect
            x="38.2"
            y="8.2"
            width="3.2"
            height="19.6"
            rx="1"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1"
          />
          <circle cx="9.2" cy="9.2" r="1.1" fill="rgba(255, 255, 255, 0.5)" />
          <circle cx="9.2" cy="26.8" r="1.1" fill="rgba(255, 255, 255, 0.5)" />
          <circle cx="35.5" cy="9.2" r="1.1" fill="rgba(255, 255, 255, 0.5)" />
          <circle cx="35.5" cy="26.8" r="1.1" fill="rgba(255, 255, 255, 0.5)" />
        </>
      )}

      {isSleek && (
        <path
          d="M11 11.5 L31 12 M11 24.5 L31 24"
          stroke="rgba(255, 255, 255, 0.28)"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      )}

      {isCompact && (
        <>
          <rect x="9.5" y="13.5" width="3.5" height="2.2" rx="0.8" fill="rgba(0, 0, 0, 0.26)" />
          <rect x="9.5" y="20.3" width="3.5" height="2.2" rx="0.8" fill="rgba(0, 0, 0, 0.26)" />
        </>
      )}

      {/* Turret & Barrel variations */}
      {custom.turret === 'classic' && (
        <>
          <rect
            x="28"
            y="14.5"
            width="5.5"
            height="7"
            rx="1.6"
            fill={collarAccent}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.3"
          />
          <rect
            x="32.5"
            y="15.5"
            width="14.5"
            height="5"
            rx="1.4"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1.3"
          />
          <rect x="33.5" y="16.4" width="12" height="1.2" rx="0.6" fill="rgba(255, 255, 255, 0.2)" />
          <rect
            x="46"
            y="14.2"
            width="5.5"
            height="7.6"
            rx="1.6"
            fill="#27272A"
            stroke="#18181B"
            strokeWidth="1.3"
          />

          <circle cx="24" cy="19.2" r="8.6" fill="rgba(0, 0, 0, 0.26)" />
          <circle
            cx="22.8"
            cy="18"
            r="8.6"
            fill={color}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.6"
          />
          <path
            d="M17.2 15.6A6.4 6.4 0 0 1 25.8 12.6"
            stroke="rgba(255, 255, 255, 0.25)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle
            cx="21.8"
            cy="18"
            r="3.9"
            fill={hatchFill}
            stroke={hatchStroke}
            strokeWidth="1.3"
          />
        </>
      )}

      {custom.turret === 'twin' && (
        <>
          {/* Twin barrel collars */}
          <rect
            x="29"
            y="12.2"
            width="4.5"
            height="4.8"
            rx="1.2"
            fill={collarAccent}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.1"
          />
          <rect
            x="29"
            y="19"
            width="4.5"
            height="4.8"
            rx="1.2"
            fill={collarAccent}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.1"
          />
          {/* Dual parallel barrels (y=15 & y=21 centers) */}
          <rect
            x="32.5"
            y="13.1"
            width="14.5"
            height="3.8"
            rx="1.1"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1.2"
          />
          <rect
            x="32.5"
            y="19.1"
            width="14.5"
            height="3.8"
            rx="1.1"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1.2"
          />
          {/* Twin muzzle tips */}
          <rect
            x="45.8"
            y="12.4"
            width="4.4"
            height="5.2"
            rx="1.2"
            fill="#27272A"
            stroke="#18181B"
            strokeWidth="1.1"
          />
          <rect
            x="45.8"
            y="18.4"
            width="4.4"
            height="5.2"
            rx="1.2"
            fill="#27272A"
            stroke="#18181B"
            strokeWidth="1.1"
          />

          {/* Broad rounded-rect turret */}
          <rect x="14.4" y="10.2" width="18" height="18" rx="5.5" fill="rgba(0, 0, 0, 0.26)" />
          <rect
            x="13.2"
            y="9"
            width="18"
            height="18"
            rx="5.5"
            fill={color}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.6"
          />
          <rect x="15.4" y="10.6" width="13.6" height="3.2" rx="1.5" fill="rgba(255, 255, 255, 0.22)" />
          <circle cx="21.5" cy="14.6" r="2.7" fill={hatchFill} stroke={hatchStroke} strokeWidth="1.2" />
          <circle cx="21.5" cy="21.4" r="2.7" fill={hatchFill} stroke={hatchStroke} strokeWidth="1.2" />
        </>
      )}

      {custom.turret === 'sniper' && (
        <>
          {/* Collar strip */}
          <rect
            x="28"
            y="14.8"
            width="5"
            height="6.4"
            rx="1.4"
            fill={collarAccent}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.2"
          />
          {/* Longer slender rail barrel */}
          <rect
            x="32"
            y="16.2"
            width="17.8"
            height="3.6"
            rx="1"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1.2"
          />
          <rect x="33" y="16.9" width="15.5" height="1" rx="0.5" fill="rgba(255, 255, 255, 0.24)" />
          {/* Slotted muzzle brake */}
          <rect
            x="49"
            y="14.7"
            width="5.2"
            height="6.6"
            rx="1.2"
            fill="#27272A"
            stroke="#18181B"
            strokeWidth="1.2"
          />
          <path d="M50.8 15.7V20.3M52.6 15.7V20.3" stroke="#18181B" strokeWidth="1" />

          {/* Compact round turret + optical scope */}
          <circle cx="23.4" cy="19.2" r="7.7" fill="rgba(0, 0, 0, 0.26)" />
          <circle
            cx="22.2"
            cy="18"
            r="7.7"
            fill={color}
            stroke="rgba(15, 15, 15, 0.55)"
            strokeWidth="1.6"
          />
          <rect
            x="18.6"
            y="8.7"
            width="8.4"
            height="3.3"
            rx="1.2"
            fill="#18181B"
            stroke="#3F3F46"
            strokeWidth="1"
          />
          <circle cx="25.6" cy="10.35" r="1.1" fill={accentHex ?? '#38BDF8'} />
          <circle
            cx="21.4"
            cy="18"
            r="3.4"
            fill={hatchFill}
            stroke={hatchStroke}
            strokeWidth="1.3"
          />
        </>
      )}

      {custom.turret === 'hex' && (
        <>
          {/* Angled trapezoidal barrel shroud + inner muzzle */}
          <polygon
            points="28.5,13.8 43.5,15.1 43.5,20.9 28.5,22.2"
            fill="#3F3F46"
            stroke="#18181B"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <rect x="29.5" y="14.5" width="3" height="7" rx="0.8" fill={collarAccent} />
          <rect
            x="43.5"
            y="15.8"
            width="7"
            height="4.4"
            rx="1"
            fill="#27272A"
            stroke="#18181B"
            strokeWidth="1.2"
          />

          {/* Angular hexagonal stealth turret */}
          <polygon
            points="18.6,10.8 27.8,10.8 32.5,19.2 27.8,27.6 18.6,27.6 14,19.2"
            fill="rgba(0, 0, 0, 0.26)"
          />
          <polygon
            points="17.4,9.6 26.6,9.6 31.3,18 26.6,26.4 17.4,26.4 12.8,18"
            fill={color}
            stroke="rgba(15, 15, 15, 0.58)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M17.8 11.4 H25.6"
            stroke="rgba(255, 255, 255, 0.28)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <polygon
            points="19.2,14.5 23.8,14.5 26,18 23.8,21.5 19.2,21.5 17,18"
            fill={hatchFill}
            stroke={hatchStroke}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}
