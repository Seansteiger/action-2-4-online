import { useCallback, useEffect, useState } from 'react';
import { TEAM_COLORS, type GameSnapshot, type RoomState } from '@action24/shared';
import { inputManager } from './input/InputManager';
import { MobileControls } from './input/MobileControls';
import { socketClient } from './network/SocketClient';
import { GameCanvas } from './renderer/GameCanvas';
import { soundEngine } from './renderer/SoundEngine';
import { HudOverlay } from './ui/HudOverlay';
import { LobbyScreen } from './ui/LobbyScreen';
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
  const [isCustomizingControls, setIsCustomizingControls] = useState<boolean>(false);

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
    if (room && (room.phase === 'countdown' || room.phase === 'playing')) {
      inputManager.start();
    } else {
      inputManager.stop();
      setIsCustomizingControls(false);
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

  const handleToggleCustomizeControls = useCallback(() => {
    setIsCustomizingControls((prev) => {
      const next = !prev;
      if (next) {
        setShowTouchControls(true);
      }
      return next;
    });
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
    setIsCustomizingControls(false);
  }, []);

  const handleRematch = useCallback(() => {
    socketClient.rematch();
  }, []);

  if (!room || room.phase === 'lobby') {
    return (
      <LobbyScreen
        room={room}
        localPlayerId={localPlayerId}
        connected={connected}
        error={error}
        onClearError={handleClearError}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  const activePhase = snapshot?.phase ?? room.phase;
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
    <main className="game-viewport relative w-screen h-[100dvh] bg-neutral-950 overflow-hidden select-none">
      <GameCanvas
        players={room.players}
        localPlayerId={localPlayerId}
        onSnapshotUpdate={setSnapshot}
      />

      <HudOverlay
        room={room}
        snapshot={snapshot}
        localPlayerId={localPlayerId}
        muted={muted}
        onToggleMute={handleToggleMute}
        showTouchControls={showTouchControls}
        onToggleTouchControls={handleToggleTouchControls}
        isCustomizingControls={isCustomizingControls}
        onToggleCustomizeControls={handleToggleCustomizeControls}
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

      {activePhase === 'gameover' && snapshot && (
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
