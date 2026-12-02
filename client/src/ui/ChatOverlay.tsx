import { useState, type FormEvent } from 'react';
import type { ChatMessage } from '@action24/shared';

export interface ChatOverlayProps {
  messages: ChatMessage[];
  canSend: boolean;
  onSend: (text: string) => void;
}

const QUICK_REACTIONS = ['Nice shot!', 'Close!', 'GG'] as const;

export function ChatOverlay({
  messages,
  canSend,
  onSend,
}: ChatOverlayProps): JSX.Element | null {
  const [draft, setDraft] = useState('');
  const visibleMessages = messages.slice(-2);

  if (visibleMessages.length === 0 && !canSend) {
    return null;
  }

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      return;
    }
    onSend(trimmed);
    setDraft('');
  };

  return (
    <>
      {visibleMessages.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-12 z-40 flex max-w-[min(90vw,460px)] -translate-x-1/2 flex-col items-center gap-1 sm:top-14"
        >
          {visibleMessages.map((msg) => (
            <div
              key={msg.id}
              className="animate-victory-caption flex max-w-full items-center gap-1.5 rounded-full border border-white/12 bg-[#181715]/48 px-3 py-1 text-xs [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]"
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: msg.playerColor }}
              />
              <span className="shrink-0 font-bold text-[#F5F5F4]">{msg.playerName}</span>
              <span className="truncate text-[#E7E5E4]">{msg.text}</span>
            </div>
          ))}
        </div>
      )}

      {canSend && (
        <div className="pointer-events-auto fixed bottom-2.5 left-1/2 z-40 flex w-[min(94vw,440px)] -translate-x-1/2 flex-col items-center gap-1.5 sm:bottom-4">
          <div className="flex items-center gap-1.5">
            {QUICK_REACTIONS.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => onSend(phrase)}
                className="cursor-pointer rounded-full border border-[#3A3631]/85 bg-[#181715]/78 px-2.5 py-0.5 text-[11px] font-semibold text-[#A8A29E] transition-[transform,background-color,color] duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.98]"
              >
                {phrase}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex w-full items-center gap-1.5 rounded-[14px] border border-[#3A3631]/85 bg-[#181715]/78 p-1.5 backdrop-blur-sm"
          >
            <input
              type="text"
              value={draft}
              maxLength={80}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              onKeyUp={(e) => e.stopPropagation()}
              placeholder="Spectator chat..."
              aria-label="Spectator chat message"
              className="min-w-0 flex-1 select-text rounded-[8px] bg-transparent px-2.5 py-1 text-xs font-medium text-[#F5F5F4] placeholder-[#A8A29E]/60 outline-none sm:text-sm"
            />
            <button
              type="submit"
              disabled={draft.trim().length === 0}
              className="shrink-0 cursor-pointer rounded-[8px] bg-[#D97706] px-3 py-1.5 text-xs font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Send
            </button>
          </form>
        </div>
      )}
    </>
  );
}
