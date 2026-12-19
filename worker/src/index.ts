import { DurableObject } from 'cloudflare:workers';
import {
  SOCKET_EVENTS,
  type GameModeId,
  type PlayerInput,
  type RoomSettings,
  type TankCustomization,
  type VoiceSignalPayload,
} from '@action24/shared';
import { RoomManager } from '../../server/src/RoomManager.js';

export interface Env {
  GAME_SERVER: DurableObjectNamespace<GameServerDO>;
}

interface ConnectedClient {
  ws: WebSocket;
  rooms: Set<string>;
}

interface WireMessage {
  e?: string;
  d?: unknown;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const WS_READY_STATE_OPEN = 1;

export class GameServerDO extends DurableObject<Env> {
  private readonly clients = new Map<string, ConnectedClient>();
  private readonly roomManager: RoomManager;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    const ioAdapter = {
      to: (target: string) => ({
        emit: (event: string, payload?: unknown) => {
          const encoded = JSON.stringify({ e: event, d: payload });
          for (const [clientId, client] of this.clients) {
            if (clientId === target || client.rooms.has(target)) {
              this.safeSend(client.ws, encoded);
            }
          }
        },
      }),
      sockets: {
        sockets: {
          get: (id: string) => {
            const client = this.clients.get(id);
            if (!client) return undefined;
            return {
              id,
              join: (roomCode: string) => {
                client.rooms.add(roomCode);
              },
              leave: (roomCode: string) => {
                client.rooms.delete(roomCode);
              },
              emit: (event: string, payload?: unknown) => {
                this.safeSend(client.ws, JSON.stringify({ e: event, d: payload }));
              },
            };
          },
        },
      },
    };

    this.roomManager = new RoomManager(ioAdapter as never);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          rooms: this.roomManager.getRoomCount(),
        },
        { headers: CORS_HEADERS }
      );
    }

    if (url.pathname === '/ws') {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', {
          status: 426,
          headers: CORS_HEADERS,
        });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];

      server.accept();

      const socketId = crypto.randomUUID();
      this.clients.set(socketId, {
        ws: server,
        rooms: new Set([socketId]),
      });

      this.safeSend(server, JSON.stringify({ e: 'hello', d: { id: socketId } }));

      let cleanedUp = false;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        this.clients.delete(socketId);
        this.roomManager.handleDisconnect(socketId);
      };

      server.addEventListener('message', (event: MessageEvent) => {
        this.handleMessage(socketId, event.data);
      });

      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return Response.json({ ok: false, error: 'Not found' }, { status: 404, headers: CORS_HEADERS });
  }

  private safeSend(ws: WebSocket, payload: string): void {
    try {
      if (ws.readyState === WS_READY_STATE_OPEN) {
        ws.send(payload);
      }
    } catch {
      // Socket may be closing or already closed; cleanup is handled by close/error events.
    }
  }

  private handleMessage(socketId: string, rawData: string | ArrayBuffer): void {
    if (typeof rawData !== 'string') return;

    let msg: WireMessage;
    try {
      msg = JSON.parse(rawData) as WireMessage;
    } catch {
      return;
    }

    if (!msg || typeof msg.e !== 'string') return;
    const payload = msg.d as Record<string, unknown> | undefined;

    switch (msg.e) {
      case SOCKET_EVENTS.ROOM_CREATE: {
        const name = typeof payload?.name === 'string' ? payload.name : '';
        const color = typeof payload?.color === 'string' ? payload.color : undefined;
        const tankCustomization =
          payload?.tankCustomization && typeof payload.tankCustomization === 'object'
            ? (payload.tankCustomization as Partial<TankCustomization>)
            : undefined;
        this.roomManager.createRoom(socketId, name, color, tankCustomization);
        break;
      }
      case SOCKET_EVENTS.ROOM_JOIN: {
        const code = typeof payload?.code === 'string' ? payload.code : '';
        const name = typeof payload?.name === 'string' ? payload.name : '';
        const color = typeof payload?.color === 'string' ? payload.color : undefined;
        const tankCustomization =
          payload?.tankCustomization && typeof payload.tankCustomization === 'object'
            ? (payload.tankCustomization as Partial<TankCustomization>)
            : undefined;
        this.roomManager.joinRoom(socketId, code, name, color, tankCustomization);
        break;
      }
      case SOCKET_EVENTS.ROOM_LEAVE: {
        this.roomManager.leaveRoom(socketId);
        break;
      }
      case SOCKET_EVENTS.ROOM_SELECT_MODE: {
        const mode = payload?.mode as GameModeId | undefined;
        if (mode) {
          this.roomManager.selectMode(socketId, mode);
        }
        break;
      }
      case SOCKET_EVENTS.ROOM_SELECT_COLOR: {
        const color = typeof payload?.color === 'string' ? payload.color : '';
        this.roomManager.selectColor(socketId, color);
        break;
      }
      case SOCKET_EVENTS.ROOM_SELECT_TANK_CUSTOMIZATION: {
        const customization =
          payload?.customization && typeof payload.customization === 'object'
            ? (payload.customization as Partial<TankCustomization>)
            : {};
        this.roomManager.selectTankCustomization(socketId, customization);
        break;
      }
      case SOCKET_EVENTS.ROOM_UPDATE_SETTINGS: {
        if (payload && typeof payload === 'object') {
          this.roomManager.updateSettings(socketId, payload as Partial<RoomSettings>);
        }
        break;
      }
      case SOCKET_EVENTS.ROOM_TOGGLE_READY: {
        this.roomManager.toggleReady(socketId);
        break;
      }
      case SOCKET_EVENTS.ROOM_SWITCH_TEAM: {
        const playerId = typeof payload?.playerId === 'string' ? payload.playerId : undefined;
        const team =
          payload?.team === 0 || payload?.team === 1 || payload?.team === 2
            ? payload.team
            : undefined;
        this.roomManager.switchTeam(socketId, playerId, team);
        break;
      }
      case SOCKET_EVENTS.ROOM_TOGGLE_TEAM_LOCK: {
        const playerId = typeof payload?.playerId === 'string' ? payload.playerId : '';
        const locked = typeof payload?.locked === 'boolean' ? payload.locked : undefined;
        if (playerId) {
          this.roomManager.toggleTeamLock(socketId, playerId, locked);
        }
        break;
      }
      case SOCKET_EVENTS.ROOM_ADD_BOT: {
        this.roomManager.addBot(socketId);
        break;
      }
      case SOCKET_EVENTS.ROOM_KICK: {
        const playerId = typeof payload?.playerId === 'string' ? payload.playerId : '';
        if (playerId) {
          this.roomManager.kickPlayer(socketId, playerId);
        }
        break;
      }
      case SOCKET_EVENTS.ROOM_START: {
        this.roomManager.startGame(socketId);
        break;
      }
      case SOCKET_EVENTS.ROOM_REMATCH: {
        this.roomManager.rematch(socketId);
        break;
      }
      case SOCKET_EVENTS.PLAYER_INPUT: {
        if (payload && typeof payload === 'object') {
          this.roomManager.applyInput(socketId, payload as unknown as PlayerInput);
        }
        break;
      }
      case SOCKET_EVENTS.ROOM_EMOTE: {
        this.roomManager.triggerEmote(socketId, payload?.emote);
        break;
      }
      case SOCKET_EVENTS.ROOM_CHAT: {
        this.roomManager.sendChat(socketId, payload?.text);
        break;
      }
      case SOCKET_EVENTS.VOICE_STATE: {
        this.roomManager.setVoiceState(
          socketId,
          Boolean(payload?.joined),
          Boolean(payload?.muted)
        );
        break;
      }
      case SOCKET_EVENTS.VOICE_SIGNAL: {
        const targetId = typeof payload?.targetId === 'string' ? payload.targetId : '';
        const signal = payload?.signal as VoiceSignalPayload | undefined;
        if (targetId && signal) {
          this.roomManager.relayVoiceSignal(socketId, targetId, signal);
        }
        break;
      }
      case SOCKET_EVENTS.NET_PING: {
        if (typeof payload?.t === 'number' && Number.isFinite(payload.t)) {
          const client = this.clients.get(socketId);
          if (client) {
            this.safeSend(
              client.ws,
              JSON.stringify({ e: SOCKET_EVENTS.NET_PONG, d: { t: payload.t } })
            );
          }
        }
        break;
      }
      default:
        break;
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/health') {
      const id = env.GAME_SERVER.idFromName('global-afr-v1');
      const stub = env.GAME_SERVER.get(id, { locationHint: 'afr' });
      return stub.fetch(request);
    }

    return Response.json(
      { ok: false, error: 'Not found' },
      { status: 404, headers: CORS_HEADERS }
    );
  },
};
