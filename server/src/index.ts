import cors from 'cors';
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import { Server } from 'socket.io';
import {
  SERVER_TICK_HZ,
  SOCKET_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@action24/shared';
import { RoomManager } from './RoomManager.js';

const PORT = Number(process.env.PORT) || 3001;

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json());

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const roomManager = new RoomManager(io);

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: roomManager.getRoomCount(),
  });
});

io.on('connection', (socket) => {
  socket.on(SOCKET_EVENTS.ROOM_CREATE, (payload) => {
    roomManager.createRoom(
      socket.id,
      payload?.name ?? '',
      payload?.color,
      payload?.tankCustomization
    );
  });

  socket.on(SOCKET_EVENTS.ROOM_JOIN, (payload) => {
    roomManager.joinRoom(
      socket.id,
      payload?.code ?? '',
      payload?.name ?? '',
      payload?.color,
      payload?.tankCustomization
    );
  });

  socket.on(SOCKET_EVENTS.ROOM_LEAVE, () => {
    roomManager.leaveRoom(socket.id);
  });

  socket.on(SOCKET_EVENTS.ROOM_SELECT_MODE, (payload) => {
    if (payload?.mode) {
      roomManager.selectMode(socket.id, payload.mode);
    }
  });

  socket.on(SOCKET_EVENTS.ROOM_SELECT_COLOR, (payload) => {
    roomManager.selectColor(socket.id, payload?.color ?? '');
  });

  socket.on(SOCKET_EVENTS.ROOM_SELECT_TANK_CUSTOMIZATION, (payload) => {
    roomManager.selectTankCustomization(socket.id, payload?.customization ?? {});
  });

  socket.on(SOCKET_EVENTS.ROOM_UPDATE_SETTINGS, (payload) => {
    if (payload) {
      roomManager.updateSettings(socket.id, payload);
    }
  });

  socket.on(SOCKET_EVENTS.ROOM_TOGGLE_READY, () => {
    roomManager.toggleReady(socket.id);
  });

  socket.on(SOCKET_EVENTS.ROOM_SWITCH_TEAM, (payload) => {
    roomManager.switchTeam(
      socket.id,
      typeof payload?.playerId === 'string' ? payload.playerId : undefined,
      payload?.team === 0 || payload?.team === 1 || payload?.team === 2 ? payload.team : undefined
    );
  });

  socket.on(SOCKET_EVENTS.ROOM_TOGGLE_TEAM_LOCK, (payload) => {
    if (typeof payload?.playerId === 'string') {
      roomManager.toggleTeamLock(
        socket.id,
        payload.playerId,
        typeof payload.locked === 'boolean' ? payload.locked : undefined
      );
    }
  });

  socket.on(SOCKET_EVENTS.ROOM_ADD_BOT, () => {
    roomManager.addBot(socket.id);
  });

  socket.on(SOCKET_EVENTS.ROOM_KICK, (payload) => {
    if (typeof payload?.playerId === 'string') {
      roomManager.kickPlayer(socket.id, payload.playerId);
    }
  });

  socket.on(SOCKET_EVENTS.ROOM_START, () => {
    roomManager.startGame(socket.id);
  });

  socket.on(SOCKET_EVENTS.ROOM_REMATCH, () => {
    roomManager.rematch(socket.id);
  });

  socket.on(SOCKET_EVENTS.PLAYER_INPUT, (input) => {
    if (input) {
      roomManager.applyInput(socket.id, input);
    }
  });

  socket.on(SOCKET_EVENTS.ROOM_EMOTE, (payload) => {
    roomManager.triggerEmote(socket.id, payload?.emote);
  });

  socket.on(SOCKET_EVENTS.ROOM_CHAT, (payload) => {
    roomManager.sendChat(socket.id, payload?.text);
  });

  socket.on(SOCKET_EVENTS.VOICE_STATE, (payload) => {
    roomManager.setVoiceState(socket.id, Boolean(payload?.joined), Boolean(payload?.muted));
  });

  socket.on(SOCKET_EVENTS.VOICE_SIGNAL, (payload) => {
    if (payload?.targetId && payload?.signal) {
      roomManager.relayVoiceSignal(socket.id, payload.targetId, payload.signal);
    }
  });

  socket.on(SOCKET_EVENTS.NET_PING, (payload) => {
    if (payload && typeof payload.t === 'number') {
      socket.emit(SOCKET_EVENTS.NET_PONG, { t: payload.t });
    }
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id);
  });
});

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }

  return addresses;
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Tank Action Multiplayer server listening on http://localhost:${PORT} (${SERVER_TICK_HZ} Hz)`);
  const lanIps = getLanIpv4Addresses();
  if (lanIps.length > 0) {
    for (const ip of lanIps) {
      console.log(`LAN URL for phones: http://${ip}:5173 (API: http://${ip}:${PORT})`);
    }
  } else {
    console.log('No external LAN IPv4 interfaces detected.');
  }
});
