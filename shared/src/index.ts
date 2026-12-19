export * from './constants.js';
export * from './maps.js';
export * from './royaleMap.js';
export * from './types.js';

export function lerpAngle(a: number, b: number, t: number): number {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}
