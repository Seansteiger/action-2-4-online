import { useCallback, useEffect, useRef, useState } from 'react';
import { TEAM_COLORS, type GameSnapshot, type RoomPhase, type RoomState } from '@action24/shared';
import { inputManager } from './input/InputManager';
import { MobileControls } from './input/MobileControls';
import { socketClient } from './network/SocketClient';
import { GameCanvas } from './renderer/GameCanvas';
import { soundEngine } from './renderer/SoundEngine';
import { HudOverlay } from './ui/HudOverlay';
import { LobbyScreen } from './ui/LobbyScreen';
import { SettingsModal } from './ui/SettingsModal';
import { VictoryModal } from './ui/VictoryModal';

export default function App() {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [connected, setConnected] = useState<boolean>(socketClient.getConnected());
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(
    socketClient.getSocketId()
  );
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(soundEngine.isMuted());
  const [showTouchControls, setShowTouchControls] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isCustomizingControls, setIsCustomizingControls] = useState<boolean>(false);
  const prevPhaseRef = useRef<RoomPhase | undefined>(undefined);

  useEffect(() => {
    socketClient.connect();

    const unsubConn = socketClient.onConnectionChange((isConnected) => {
      setConnected(isConnected);
      setLocalPlayerId(socketClient.getSocketId());
    });

    const unsubRoom = socketClient.onRoomState((nextRoom) => {
      setRoom(nextRoom);
      setLocalPlayerId(socketClient.getSocketId());
      setError(null);
      if (nextRoom.phase === 'lobby') {
        socketClient.clearSnapshots();
        setSnapshot(null);
      }
    });

    const unsubLeave = socketClient.onRoomLeave(() => {
      inputManager.stop();
      setRoom(null);
      setSnapshot(null);
      setError(null);
      setIsSettingsOpen(false);
      setIsCustomizingControls(false);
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

    const unlockAudio = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);

    return () => {
      unsubConn();
      unsubRoom();
      unsubLeave();
      unsubSnap();
      unsubError();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      inputManager.stop();
      socketClient.disconnect();
    };
  }, []);

  const activeMode = snapshot?.mode ?? room?.mode ?? 'tank';

  useEffect(() => {
    inputManager.setMode(activeMode);
  }, [activeMode]);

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

  useEffect(() => {
    if (activeMode === 'soccer') {
      setIsCustomizingControls(false);
    }
  }, [activeMode]);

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
    socketClient.leaveRoom();
    setRoom(null);
    setSnapshot(null);
    setError(null);
    setIsSettingsOpen(false);
    setIsCustomizingControls(false);
  }, []);

  const handleRematch = useCallback(() => {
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
    const previewControlMode = room?.mode === 'race' ? 'race' : 'tank';
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#181715]">
        <LobbyScreen
          room={room}
          localPlayerId={localPlayerId}
          connected={connected}
          error={error}
          onClearError={handleClearError}
          onOpenSettings={handleOpenSettings}
          onLeaveRoom={handleLeaveRoom}
        />

        <SettingsModal
          open={isSettingsOpen}
          onClose={handleCloseSettings}
          muted={muted}
          onToggleMute={handleToggleMute}
          showTouchControls={showTouchControls}
          onToggleTouchControls={handleToggleTouchControls}
          onOpenCustomizeControls={handleOpenCustomizeControls}
          showControlsOption={!room || room.mode !== 'soccer'}
        />

        {isCustomizingControls && (
          <MobileControls
            mode={previewControlMode}
            previewMode={true}
            isCustomizing={true}
            onCloseCustomize={handleCloseCustomizeControls}
          />
        )}
      </div>
    );
  }

  const activePhase: RoomPhase =
    room.phase === 'gameover' || snapshot?.phase === 'gameover'
      ? 'gameover'
      : (snapshot?.phase ?? room.phase);
  const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
  const isTeamColor =
    activeMode === 'soccer' || (activeMode === 'tank' && room.settings.tankTeamMode);
  const playerColor = localPlayer
    ? isTeamColor
      ? TEAM_COLORS[localPlayer.team]
      : localPlayer.color
    : undefined;
  const localTankEntity =
    activeMode === 'tank' && localPlayerId && snapshot
      ? snapshot.entities.find(
          (e) =>
            e.kind === 'tank' &&
            (e.ownerId === localPlayerId || e.id === localPlayerId)
        )
      : undefined;
  const localReloadPct = localTankEntity?.reloadPct ?? 1;

  return (
    <main className="game-viewport relative w-screen h-[100dvh] bg-[#181715] overflow-hidden select-none">
      <GameCanvas
        players={room.players}
        localPlayerId={localPlayerId}
        onSnapshotUpdate={handleCanvasSnapshotUpdate}
      />

      <HudOverlay
        room={room}
        snapshot={snapshot}
        localPlayerId={localPlayerId}
        onOpenSettings={handleOpenSettings}
        onLeaveRoom={handleLeaveRoom}
      />

      {activePhase !== 'gameover' && (
        <MobileControls
          mode={activeMode}
          playerColor={playerColor}
          reloadPct={localReloadPct}
          forceShow={showTouchControls}
          isCustomizing={isCustomizingControls}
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
        showControlsOption={activeMode !== 'soccer'}
      />

      {activePhase === 'gameover' && (
        <VictoryModal
          room={room}
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          onRematch={handleRematch}
          onLeaveRoom={handleLeaveRoom}
        />
      )}
    </main>
  );
}
