import { enterLandscapeFullscreen, isFullscreenSupported } from '../utils/displayMode';

export interface LandscapeGateProps {
  actionLabel?: string;
  onSecondaryAction?: () => void;
}

export function LandscapeGate({
  actionLabel = 'Leave Match',
  onSecondaryAction,
}: LandscapeGateProps): JSX.Element {
  const canFullscreen = isFullscreenSupported();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="landscape-gate-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#181715]/98 p-6 text-center backdrop-blur-md select-none"
      style={{
        paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
        paddingLeft: 'max(1.5rem, env(safe-area-inset-left))',
        paddingRight: 'max(1.5rem, env(safe-area-inset-right))',
      }}
    >
      <div className="animate-modal-enter flex w-full max-w-sm flex-col items-center gap-5 rounded-[22px] border border-[#3A3631] bg-[#22201D] px-6 py-7 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05),0_20px_48px_rgba(0,0,0,0.65)]">
        <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[#3A3631] bg-[#181715] text-[#D97706]">
          <svg
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
            className="h-12 w-12 animate-rotate-landscape"
          >
            <rect
              x="20"
              y="8"
              width="24"
              height="48"
              rx="4.5"
              stroke="currentColor"
              strokeWidth="3"
            />
            <line
              x1="28"
              y1="49"
              x2="36"
              y2="49"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M11 26C11 19 15 14 21 12"
              stroke="#F5F5F4"
              strokeOpacity="0.55"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M53 38C53 45 49 50 43 52"
              stroke="#F5F5F4"
              strokeOpacity="0.55"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div className="flex flex-col gap-2">
          <h2
            id="landscape-gate-title"
            className="text-xl font-black tracking-tight text-[#F5F5F4]"
          >
            Rotate to Landscape
          </h2>
          <p className="text-sm leading-relaxed text-[#A8A29E]">
            Tank Action plays in landscape mode on mobile for a full-screen battlefield.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2.5">
          {canFullscreen && (
            <button
              type="button"
              onClick={() => void enterLandscapeFullscreen()}
              className="w-full rounded-[12px] bg-[#D97706] px-4 py-3 text-sm font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] cursor-pointer"
            >
              Switch to Landscape Fullscreen
            </button>
          )}

          {onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="w-full rounded-[12px] border border-[#3A3631] bg-[#2C2925] px-4 py-2.5 text-xs font-semibold text-[#A8A29E] transition-[transform,background-color,color] duration-150 hover:bg-[#3A3631] hover:text-[#F5F5F4] active:scale-[0.98] cursor-pointer"
            >
              {actionLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
