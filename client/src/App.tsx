import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TEAM_COLORS,
  type ChatMessage,
  type GameModeId,
  type GameSnapshot,
  type RoomPhase,
  type RoomState,
  type TankEmoteId,
} from '@action24/shared';
import { inputManager } from './input/InputManager';
import { MobileControls } from './input/MobileControls';
import { socketClient } from './network/SocketClient';
import { voiceChatManager, type VoiceUiState } from './network/VoiceChatManager';
import { GameCanvas } from './renderer/GameCanvas';
import { soundEngine } from './renderer/SoundEngine';
import { ChatOverlay } from './ui/ChatOverlay';
import { HudOverlay } from './ui/HudOverlay';
import { LandscapeGate } from './ui/LandscapeGate';
import { LobbyScreen } from './ui/LobbyScreen';
import { SettingsModal } from './ui/SettingsModal';
import { VictoryModal } from './ui/VictoryModal';
import { useIsPortraitMobile } from './utils/displayMode';
import { installPwaNativeGuards, usePwa } from './utils/pwa';

export default function App() {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [spectatorTargetId, setSpectatorTargetId] = useState<string | null>(null);
  const [connected, setConnected] = useState<boolean>(socketClient.getConnected());
  const [pingMs, setPingMs] = useState<number | null>(socketClient.getPingMs());
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(
    socketClient.getSocketId()
  );
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(soundEngine.isMuted());
  const [showTouchControls, setShowTouchControls] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isCustomizingControls, setIsCustomizingControls] = useState<boolean>(false);
  const [showVictoryModal, setShowVictoryModal] = useState<boolean>(false);
  const [canSkipVictory, setCanSkipVictory] = useState<boolean>(false);
  const [voiceState, setVoiceState] = useState<VoiceUiState>(() => voiceChatManager.getState());
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [lobbyChatMessages, setLobbyChatMessages] = useState<ChatMessage[]>([]);
  const chatTimersRef = useRef<Map<string, number>>(new Map());
  const roomPhaseRef = useRef<RoomPhase>('lobby');
  const roomCodeRef = useRef<string | null>(null);
  const prevPhaseRef = useRef<RoomPhase | undefined>(undefined);
  const isPortraitMobile = useIsPortraitMobile();
  const pwa = usePwa();
  const [updateDismissed, setUpdateDismissed] = useState<boolean>(false);
  const overlayHistoryPushedRef = useRef<boolean>(false);
  const closingOverlayFromPopstateRef = useRef<boolean>(false);

  const clearChatMessages = useCallback(() => {
    for (const timer of chatTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    chatTimersRef.current.clear();
    setChatMessages([]);
  }, []);

  useEffect(() => {
    socketClient.connect();

    const unsubConn = socketClient.onConnectionChange((isConnected) => {
      setConnected(isConnected);
      setLocalPlayerId(socketClient.getSocketId());
    });

    const unsubPing = socketClient.onPingChange((nextPing) => {
      setPingMs(nextPing);
    });

    const unsubRoom = socketClient.onRoomState((nextRoom) => {
      setRoom(nextRoom);
      if (roomCodeRef.current !== nextRoom.code) {
        roomCodeRef.current = nextRoom.code;
        setLobbyChatMessages([]);
      }
      roomPhaseRef.current = nextRoom.phase;
      setLocalPlayerId(socketClient.getSocketId());
      setError(null);
      if (nextRoom.phase === 'lobby') {
        socketClient.clearSnapshots();
        setSnapshot(null);
      }
    });

    const unsubLeave = socketClient.onRoomLeave(() => {
      inputManager.stop();
      voiceChatManager.leave();
      clearChatMessages();
      setRoom(null);
      roomCodeRef.current = null;
      roomPhaseRef.current = 'lobby';
      setSnapshot(null);
      setError(null);
      setLobbyChatMessages([]);
      setIsSettingsOpen(false);
      setIsCustomizingControls(false);
      setShowVictoryModal(false);
      setCanSkipVictory(false);
    });

    const unsubSnap = socketClient.onSnapshot((nextSnapshot) => {
      if (nextSnapshot.phase === 'gameover') {
        setSnapshot(nextSnapshot);
      } else {
        setSnapshot((prev) => prev ?? nextSnapshot);
      }
    });

    const unsubError = socketClient.onError((message) => {
      setError(message);
    });

    const unsubKicked = socketClient.onKicked((reason) => {
      inputManager.stop();
      voiceChatManager.leave();
      clearChatMessages();
      socketClient.clearSnapshots();
      setRoom(null);
      roomCodeRef.current = null;
      roomPhaseRef.current = 'lobby';
      setLobbyChatMessages([]);
      setSnapshot(null);
      setIsSettingsOpen(false);
      setIsCustomizingControls(false);
      setShowVictoryModal(false);
      setCanSkipVictory(false);
      setError(reason || 'You were removed from the room.');
    });

    const unsubVoice = voiceChatManager.subscribe(setVoiceState);

    const unsubChat = socketClient.onChat((msg) => {
      if (roomPhaseRef.current === 'lobby') {
        setLobbyChatMessages((prev) => [...prev.filter((item) => item.id !== msg.id), msg].slice(-40));
        return;
      }
      setChatMessages((prev) => [...prev.filter((item) => item.id !== msg.id).slice(-3), msg]);
      const existingTimer = chatTimersRef.current.get(msg.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const timer = window.setTimeout(() => {
        chatTimersRef.current.delete(msg.id);
        setChatMessages((prev) => prev.filter((item) => item.id !== msg.id));
      }, 4500);
      chatTimersRef.current.set(msg.id, timer);
    });

    const unlockAudio = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);

    return () => {
      unsubConn();
      unsubPing();
      unsubRoom();
      unsubLeave();
      unsubSnap();
      unsubError();
      unsubKicked();
      unsubVoice();
      unsubChat();
      clearChatMessages();
      voiceChatManager.leave();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      inputManager.stop();
      socketClient.disconnect();
    };
  }, [clearChatMessages]);

  const activeMode: GameModeId = snapshot?.mode ?? room?.mode ?? 'tank';
  const activePhase: RoomPhase =
    !room || room.phase === 'lobby'
      ? (room?.phase ?? 'lobby')
      : room.phase === 'gameover' || snapshot?.phase === 'gameover'
        ? 'gameover'
        : (snapshot?.phase ?? room.phase);
  const isInActiveMatch = Boolean(room && room.phase !== 'lobby');
  const showLandscapeGate = isPortraitMobile && (isInActiveMatch || isCustomizingControls);

  useEffect(() => {
    if (showLandscapeGate) {
      inputManager.clearActiveInputs();
    }
  }, [showLandscapeGate]);

  useEffect(() => {
    if (activePhase !== 'gameover') {
      setShowVictoryModal(false);
      setCanSkipVictory(false);
      return;
    }

    setShowVictoryModal(false);
    setCanSkipVictory(false);

    const skipTimer = window.setTimeout(() => {
      setCanSkipVictory(true);
    }, 750);

    const revealTimer = window.setTimeout(() => {
      setShowVictoryModal(true);
    }, 2700);

    return () => {
      window.clearTimeout(skipTimer);
      window.clearTimeout(revealTimer);
    };
  }, [activePhase]);

  useEffect(() => {
    inputManager.setMode(activeMode);
  }, [activeMode]);

  useEffect(() => installPwaNativeGuards(), []);

  const hasOverlayOpen = isSettingsOpen || isCustomizingControls;
  useEffect(() => {
    if (!pwa.isStandalone) {
      overlayHistoryPushedRef.current = false;
      return;
    }
    if (hasOverlayOpen && !overlayHistoryPushedRef.current) {
      overlayHistoryPushedRef.current = true;
      window.history.pushState({ pwaOverlay: true }, '');
      return;
    }
    if (!hasOverlayOpen && overlayHistoryPushedRef.current) {
      overlayHistoryPushedRef.current = false;
      if (closingOverlayFromPopstateRef.current) {
        closingOverlayFromPopstateRef.current = false;
        return;
      }
      const state = window.history.state as { pwaOverlay?: boolean } | null;
      if (state?.pwaOverlay) {
        window.history.back();
      }
    }
  }, [hasOverlayOpen, pwa.isStandalone]);

  useEffect(() => {
    const onPopState = () => {
      if (!overlayHistoryPushedRef.current) return;
      closingOverlayFromPopstateRef.current = true;
      overlayHistoryPushedRef.current = false;
      setIsSettingsOpen(false);
      setIsCustomizingControls(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const phase = room?.phase;
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;

    if (phase === 'countdown' || phase === 'playing') {
      inputManager.start();
      if (prevPhase === 'lobby' || prevPhase === undefined) {
        setIsSettingsOpen(false);
        setIsCustomizingControls(false);
      }
    } else {
      inputManager.stop();
      if (phase === 'gameover') {
        setIsSettingsOpen(false);
        setIsCustomizingControls(false);
      }
    }
  }, [room?.phase]);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setMuted(soundEngine.toggleMute());
  }, []);

  const handleToggleTouchControls = useCallback(() => {
    setShowTouchControls((prev) => {
      const next = !prev;
      if (!next) {
        setIsCustomizingControls(false);
      }
      return next;
    });
  }, []);

  const handleOpenSettings = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  const handleOpenCustomizeControls = useCallback(() => {
    setIsSettingsOpen(false);
    setIsCustomizingControls(true);
  }, []);

  const handleCloseCustomizeControls = useCallback(() => {
    setIsCustomizingControls(false);
  }, []);

  const handleClearError = useCallback(() => {
    setError(null);
  }, []);

  const handleLeaveRoom = useCallback(() => {
    inputManager.stop();
    voiceChatManager.leave();
    clearChatMessages();
    setLobbyChatMessages([]);
    socketClient.leaveRoom();
    setRoom(null);
    roomCodeRef.current = null;
    roomPhaseRef.current = 'lobby';
    setSnapshot(null);
    setError(null);
    setIsSettingsOpen(false);
    setIsCustomizingControls(false);
    setShowVictoryModal(false);
    setCanSkipVictory(false);
  }, [clearChatMessages]);

  const handleToggleMic = useCallback(() => {
    void voiceChatManager.toggleMic();
  }, []);

  const handleLeaveVoice = useCallback(() => {
    voiceChatManager.leave();
  }, []);

  const handleClearVoiceError = useCallback(() => {
    voiceChatManager.clearError();
  }, []);

  const handleKickPlayer = useCallback((playerId: string) => {
    socketClient.kickPlayer(playerId);
  }, []);

  const handleSendChat = useCallback((text: string) => {
    socketClient.sendChat(text);
  }, []);

  const handleTriggerEmote = useCallback((emote: TankEmoteId) => {
    socketClient.sendEmote(emote);
  }, []);

  const handleRematch = useCallback(() => {
    setShowVictoryModal(false);
    setCanSkipVictory(false);
    socketClient.rematch();
  }, []);

  const handleCanvasSnapshotUpdate = useCallback((nextSnapshot: GameSnapshot) => {
    setSnapshot((prev) => {
      if (prev?.phase === 'gameover' && nextSnapshot.phase !== 'gameover') {
        return prev;
      }
      return nextSnapshot;
    });
  }, []);

  if (!room || room.phase === 'lobby') {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#181715]">
        <LobbyScreen
          room={room}
          localPlayerId={localPlayerId}
          connected={connected}
          pingMs={pingMs}
          error={error}
          onClearError={handleClearError}
          onOpenSettings={handleOpenSettings}
          onOpenCustomizeControls={handleOpenCustomizeControls}
          onLeaveRoom={handleLeaveRoom}
          voiceState={voiceState}
          onToggleMic={handleToggleMic}
          onClearVoiceError={handleClearVoiceError}
          chatMessages={lobbyChatMessages}
          onSendChat={handleSendChat}
          canInstallApp={pwa.canInstall}
          isIosSafari={pwa.isIosSafari}
          isStandalone={pwa.isStandalone}
          onInstallApp={pwa.promptInstall}
        />

        {pwa.updateReady && !updateDismissed && (
          <div
            role="status"
            aria-live="polite"
            className="animate-modal-enter fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[#3A3631] bg-[#22201D] py-1.5 pl-3.5 pr-2 shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_0_rgba(255,255,255,0.05)]"
          >
            <span className="whitespace-nowrap text-xs font-semibold text-[#F5F5F4]">
              Update ready
            </span>
            <button
              type="button"
              onClick={pwa.applyUpdate}
              className="cursor-pointer rounded-full bg-[#D97706] px-3 py-1 text-xs font-bold text-[#181715] transition-[transform,background-color] duration-150 hover:bg-[#B45309] active:scale-[0.98]"
            >
              Update
            </button>
            <button
              type="button"
              onClick={() => setUpdateDismissed(true)}
              aria-label="Dismiss update notification"
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-sm leading-none text-[#A8A29E] transition-colors duration-150 hover:bg-[#2C2925] hover:text-[#F5F5F4] active:scale-[0.96]"
            >
              ×
            </button>
          </div>
        )}

        <SettingsModal
          open={isSettingsOpen}
          onClose={handleCloseSettings}
          muted={muted}
          onToggleMute={handleToggleMute}
          showTouchControls={showTouchControls}
          onToggleTouchControls={handleToggleTouchControls}
          onOpenCustomizeControls={handleOpenCustomizeControls}
          isHost={Boolean(room && localPlayerId && room.hostId === localPlayerId)}
          players={room?.players}
          localPlayerId={localPlayerId}
          onKickPlayer={handleKickPlayer}
          voiceJoined={voiceState.joined}
          onLeaveVoice={handleLeaveVoice}
        />

        {isCustomizingControls && (
          <MobileControls
            mode={activeMode}
            previewMode={true}
            isCustomizing={true}
            paused={showLandscapeGate}
            onCloseCustomize={handleCloseCustomizeControls}
          />
        )}

        {showLandscapeGate && (
          <LandscapeGate
            actionLabel="Close"
            onSecondaryAction={handleCloseCustomizeControls}
          />
        )}
      </div>
    );
  }

  const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
  const isTeamColor = Boolean(
    activeMode === 'tank' &&
      (room.settings.tankTeamMode ||
        (room.settings.tankFormat && room.settings.tankFormat !== 'ffa'))
  );
  const playerColor = localPlayer
    ? isTeamColor
      ? TEAM_COLORS[localPlayer.team]
      : localPlayer.color
    : undefined;
  const localTankEntity =
    localPlayerId && snapshot
      ? snapshot.entities.find(
          (e) =>
            e.kind === 'tank' &&
            (e.ownerId === localPlayerId || e.id === localPlayerId)
        )
      : undefined;
  const localReloadPct = localTankEntity?.reloadPct ?? 1;
  const isSpectatingTank =
    activePhase === 'playing' &&
    !snapshot?.roundBanner &&
    Boolean(localTankEntity && localTankEntity.hp === 0);
  const canEmote =
    activePhase === 'playing' &&
    Boolean(localTankEntity && (localTankEntity.hp ?? 1) > 0);

  return (
    <main className="game-viewport relative w-full h-[100dvh] bg-[#181715] overflow-hidden select-none">
      <GameCanvas
        players={room.players}
        localPlayerId={localPlayerId}
        onSnapshotUpdate={handleCanvasSnapshotUpdate}
        onSpectatorTargetChange={setSpectatorTargetId}
      />

      <HudOverlay
        room={room}
        snapshot={snapshot}
        localPlayerId={localPlayerId}
        spectatorTargetId={spectatorTargetId}
        pingMs={pingMs}
        onOpenSettings={handleOpenSettings}
        onLeaveRoom={handleLeaveRoom}
        voiceState={voiceState}
        onToggleMic={handleToggleMic}
      />

      {activePhase !== 'gameover' && (
        <ChatOverlay
          messages={chatMessages}
          canSend={isSpectatingTank}
          onSend={handleSendChat}
        />
      )}

      {activePhase !== 'gameover' && !isSpectatingTank && (
        <MobileControls
          mode={activeMode}
          playerColor={playerColor}
          reloadPct={localReloadPct}
          forceShow={showTouchControls}
          isCustomizing={isCustomizingControls}
          paused={showLandscapeGate}
          canEmote={canEmote}
          activeGadget={activeMode === 'royale' ? (localTankEntity?.gadget ?? null) : null}
          fireDisabled={activeMode === 'tank' && Boolean(snapshot?.roundBanner)}
          onTriggerEmote={handleTriggerEmote}
          onCloseCustomize={handleCloseCustomizeControls}
        />
      )}

      <SettingsModal
        open={isSettingsOpen}
        onClose={handleCloseSettings}
        muted={muted}
        onToggleMute={handleToggleMute}
        showTouchControls={showTouchControls}
        onToggleTouchControls={handleToggleTouchControls}
        onOpenCustomizeControls={handleOpenCustomizeControls}
        isHost={Boolean(localPlayerId && room.hostId === localPlayerId)}
        players={room.players}
        localPlayerId={localPlayerId}
        onKickPlayer={handleKickPlayer}
        voiceJoined={voiceState.joined}
        onLeaveVoice={handleLeaveVoice}
      />

      {activePhase === 'gameover' && !showVictoryModal && (
        <div
          onClick={() => {
            if (canSkipVictory) setShowVictoryModal(true);
          }}
          className={`fixed inset-0 z-40 flex flex-col items-center justify-end px-4 pb-7 sm:pb-10 ${
            canSkipVictory ? 'cursor-pointer' : ''
          }`}
        >
          <div className="animate-victory-caption rounded-[14px] border border-[#3A3631] bg-[#181715]/82 px-5 py-2.5 text-center backdrop-blur-[2px]">
            <div className="text-base font-extrabold tracking-tight text-[#F5F5F4] sm:text-lg">
              {snapshot?.winnerText || 'Match Over'}
            </div>
            {canSkipVictory && (
              <div className="mt-0.5 text-[11px] font-medium text-[#A8A29E]">
                Tap for stats
              </div>
            )}
          </div>
        </div>
      )}

      {activePhase === 'gameover' && showVictoryModal && (
        <VictoryModal
          room={room}
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          onRematch={handleRematch}
          onLeaveRoom={handleLeaveRoom}
        />
      )}

      {showLandscapeGate && (
        <LandscapeGate
          actionLabel="Leave Match"
          onSecondaryAction={handleLeaveRoom}
        />
      )}
    </main>
  );
}
