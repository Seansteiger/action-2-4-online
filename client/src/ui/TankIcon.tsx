export interface TankIconProps {
  color: string;
  className?: string;
}

export function TankIcon({ color, className = 'h-6 w-9' }: TankIconProps): JSX.Element {
  return (
    <svg
      viewBox="0 0 56 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {/* Ground contact shadow */}
      <rect x="6.5" y="6.5" width="35" height="27" rx="5.5" fill="rgba(0, 0, 0, 0.32)" />
      <rect x="28" y="16.5" width="23.5" height="5" rx="2" fill="rgba(0, 0, 0, 0.24)" />

      {/* Top caterpillar tread */}
      <rect
        x="5"
        y="3.5"
        width="36"
        height="6.5"
        rx="2.2"
        fill="#27272A"
        stroke="#18181B"
        strokeWidth="1.4"
      />
      <path
        d="M10 4.6V8.9M15 4.6V8.9M20 4.6V8.9M25 4.6V8.9M30 4.6V8.9M35 4.6V8.9"
        stroke="#4B5563"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Bottom caterpillar tread */}
      <rect
        x="5"
        y="26"
        width="36"
        height="6.5"
        rx="2.2"
        fill="#27272A"
        stroke="#18181B"
        strokeWidth="1.4"
      />
      <path
        d="M10 27.1V31.4M15 27.1V31.4M20 27.1V31.4M25 27.1V31.4M30 27.1V31.4M35 27.1V31.4"
        stroke="#4B5563"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Armored hull */}
      <rect
        x="6.5"
        y="7.5"
        width="33"
        height="21"
        rx="4.5"
        fill={color}
        stroke="rgba(15, 15, 15, 0.55)"
        strokeWidth="1.6"
      />
      <rect x="8.5" y="9" width="29" height="5.5" rx="2" fill="rgba(255, 255, 255, 0.22)" />
      <rect x="8.5" y="23.5" width="29" height="3.5" rx="1.5" fill="rgba(0, 0, 0, 0.16)" />

      {/* Rear engine louvers */}
      <rect x="9.5" y="12.5" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />
      <rect x="9.5" y="17" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />
      <rect x="9.5" y="21.5" width="4.5" height="2" rx="0.8" fill="rgba(0, 0, 0, 0.24)" />

      {/* Cannon collar, barrel, and muzzle tip */}
      <rect
        x="28"
        y="14.5"
        width="5.5"
        height="7"
        rx="1.6"
        fill={color}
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

      {/* Turret shadow & dome */}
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
        fill="rgba(0, 0, 0, 0.22)"
        stroke="rgba(15, 15, 15, 0.55)"
        strokeWidth="1.2"
      />
    </svg>
  );
}
