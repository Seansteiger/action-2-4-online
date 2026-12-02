import { createElement, type JSX } from 'react';
import type { TankEmoteId } from '@action24/shared';

export interface TankEmoteMeta {
  id: TankEmoteId;
  label: string;
  shortLabel: string;
  hotkey: string;
}

export const VALID_TANK_EMOTES: readonly TankEmoteId[] = ['spin', 'hop', 'wave', 'salute'];

export const TANK_EMOTE_LIST: readonly TankEmoteMeta[] = [
  { id: 'spin', label: 'Spin', shortLabel: 'Spin', hotkey: '1' },
  { id: 'hop', label: 'Hop', shortLabel: 'Hop', hotkey: '2' },
  { id: 'wave', label: 'Wave', shortLabel: 'Wave', hotkey: '3' },
  { id: 'salute', label: 'Pop', shortLabel: 'Pop', hotkey: '4' },
];

export const TANK_EMOTE_BY_ID: Record<TankEmoteId, TankEmoteMeta> = {
  spin: TANK_EMOTE_LIST[0],
  hop: TANK_EMOTE_LIST[1],
  wave: TANK_EMOTE_LIST[2],
  salute: TANK_EMOTE_LIST[3],
};

export interface EmoteIconProps {
  emote: TankEmoteId;
  className?: string;
  color?: string;
}

/** Crisp custom SVG icon for each Tank emote. */
export function EmoteIcon({
  emote,
  className = 'w-5 h-5',
  color = 'currentColor',
}: EmoteIconProps): JSX.Element {
  switch (emote) {
    case 'spin':
      return createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: color,
          strokeWidth: 2.1,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className,
        },
        createElement('path', { d: 'M20 11a8 8 0 0 0-14.9-3.9' }),
        createElement('path', { d: 'M4 4.5v3.8h3.8' }),
        createElement('path', { d: 'M4 13a8 8 0 0 0 14.9 3.9' }),
        createElement('path', { d: 'M20 19.5v-3.8h-3.8' })
      );

    case 'hop':
      return createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: color,
          strokeWidth: 2.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className,
        },
        createElement('path', { d: 'M6 12.5 12 6.5l6 6' }),
        createElement('path', { d: 'M7.5 18.5 12 14l4.5 4.5' })
      );

    case 'wave':
      return createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: color,
          strokeWidth: 2.2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className,
        },
        createElement('path', {
          d: 'M3 13c2.2-4 4.3-4 6.5 0s4.3 4 6.5 0 3.2-2.5 5 0',
        }),
        createElement('path', {
          d: 'M5.5 7.5c1.5-2 3-2 4.5 0M14 17.5c1.5 2 3 2 4.5 0',
          strokeWidth: 1.8,
        })
      );

    case 'salute':
      return createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: color,
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          className,
        },
        createElement('path', {
          d: 'M12 4.5 13.7 9.8 19 11.5l-5.3 1.7L12 18.5l-1.7-5.3L5 11.5l5.3-1.7Z',
        }),
        createElement('path', { d: 'M5.5 5.5 7 7M18.5 5.5 17 7M5.5 18.5 7 17M18.5 18.5 17 17' })
      );
  }
}
