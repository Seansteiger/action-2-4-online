import type { VoicePeerState, VoiceSignalPayload } from '@action24/shared';
import { socketClient } from './SocketClient';

export interface VoiceUiState {
  supported: boolean;
  joined: boolean;
  micMuted: boolean;
  connecting: boolean;
  error: string | null;
  peers: VoicePeerState[];
  speakingIds: string[];
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const SPEAKING_POLL_MS = 160;
const SPEAKING_RMS_THRESHOLD = 0.022;

interface StreamAnalyser {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buffer: Uint8Array<ArrayBuffer>;
}

function isVoiceSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof RTCPeerConnection !== 'undefined'
  );
}

function getMicErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name ?? '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Microphone access was denied.';
    }
  }
  return 'Could not access microphone.';
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Manages low-latency 2-10 player WebRTC mesh voice chat with deterministic
 * glare-free signaling, echo cancellation, mute control, and speaking detection.
 */
export class VoiceChatManager {
  private state: VoiceUiState = {
    supported: isVoiceSupported(),
    joined: false,
    micMuted: false,
    connecting: false,
    error: null,
    peers: [],
    speakingIds: [],
  };

  private listeners = new Set<(state: VoiceUiState) => void>();
  private peerConnections = new Map<string, RTCPeerConnection>();
  private pendingIceCandidates = new Map<string, RTCIceCandidateInit[]>();
  private queuedSignalsWhileConnecting: Array<{ fromId: string; signal: VoiceSignalPayload }> = [];
  private peerRetryCounts = new Map<string, number>();
  private peerRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private remoteAudioElements = new Map<string, HTMLAudioElement>();
  private remoteStreams = new Map<string, MediaStream>();
  private localStream: MediaStream | null = null;

  private audioCtx: AudioContext | null = null;
  private localAnalyser: StreamAnalyser | null = null;
  private remoteAnalysers = new Map<string, StreamAnalyser>();
  private speakingTimer: ReturnType<typeof setInterval> | null = null;
  private joinEpoch = 0;
  private pointerUnlockAttached = false;
  private readonly handlePointerUnlock = (): void => {
    if (this.state.joined) {
      this.unlockAudioPlayback();
    }
  };

  constructor() {
    socketClient.onVoicePeers((peers) => {
      this.handleVoicePeers(peers);
    });

    socketClient.onVoiceSignal((payload) => {
      void this.handleVoiceSignal(payload);
    });

    socketClient.onRoomLeave(() => {
      this.leaveInternal(false);
      this.updateState({ peers: [], error: null });
    });

    socketClient.onKicked(() => {
      this.leaveInternal(false);
      this.updateState({ peers: [], error: null });
    });

    socketClient.onConnectionChange((connected) => {
      if (!connected) {
        this.leaveInternal(false);
        this.updateState({ peers: [] });
      }
    });
  }

  getState(): VoiceUiState {
    return this.state;
  }

  subscribe(cb: (state: VoiceUiState) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  clearError(): void {
    if (this.state.error !== null) {
      this.updateState({ error: null });
    }
  }

  unlockAudioPlayback(): void {
    this.ensureAudioContext();
    for (const audio of this.remoteAudioElements.values()) {
      void audio.play().catch(() => {});
    }
  }

  async toggleMic(): Promise<void> {
    this.unlockAudioPlayback();
    this.unlockAudioForGesture();
    if (!this.state.joined && !this.state.connecting) {
      await this.join();
    } else if (this.state.joined) {
      this.toggleMute();
    }
  }

  async join(): Promise<void> {
    this.unlockAudioPlayback();
    if (!this.state.supported) {
      this.updateState({ error: 'Voice chat is not supported in this browser.' });
      return;
    }
    if (this.state.joined || this.state.connecting) {
      return;
    }

    const epoch = ++this.joinEpoch;
    this.queuedSignalsWhileConnecting.length = 0;
    this.updateState({ connecting: true, error: null });
    this.unlockAudioForGesture();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (epoch !== this.joinEpoch) {
        return;
      }
      this.queuedSignalsWhileConnecting.length = 0;
      this.updateState({
        connecting: false,
        joined: false,
        error: getMicErrorMessage(err),
      });
      return;
    }

    if (epoch !== this.joinEpoch) {
      this.stopMediaStream(stream);
      this.queuedSignalsWhileConnecting.length = 0;
      return;
    }

    this.localStream = stream;
    for (const track of stream.getAudioTracks()) {
      track.enabled = true;
    }

    this.attachPointerUnlockListener();

    this.updateState({
      joined: true,
      connecting: false,
      micMuted: false,
      error: null,
    });

    this.startSpeakingDetection();
    this.attachLocalAnalyser(stream);

    socketClient.setVoiceState(true, false);
    this.reconcilePeers(this.state.peers);

    const queuedSignals = this.queuedSignalsWhileConnecting.splice(0);
    for (const queued of queuedSignals) {
      if (!this.state.joined) break;
      await this.handleVoiceSignal(queued);
    }
  }

  leave(): void {
    this.leaveInternal(true);
  }

  toggleMute(): void {
    if (!this.state.joined) {
      return;
    }
    const nextMuted = !this.state.micMuted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }

    const localId = socketClient.getSocketId();
    const nextSpeaking =
      nextMuted && localId
        ? this.state.speakingIds.filter((id) => id !== localId)
        : this.state.speakingIds;

    this.updateState({
      micMuted: nextMuted,
      speakingIds: nextSpeaking,
    });
    socketClient.setVoiceState(true, nextMuted);
  }

  private leaveInternal(notifyServer: boolean): void {
    this.joinEpoch += 1;
    const wasActive = this.state.joined || this.state.connecting;

    this.detachPointerUnlockListener();
    this.stopSpeakingDetection();

    if (this.localStream) {
      this.stopMediaStream(this.localStream);
      this.localStream = null;
    }

    for (const timer of this.peerRetryTimers.values()) {
      clearTimeout(timer);
    }
    this.peerRetryTimers.clear();
    this.peerRetryCounts.clear();

    for (const peerId of Array.from(this.peerConnections.keys())) {
      this.closePeer(peerId);
    }
    this.pendingIceCandidates.clear();
    this.queuedSignalsWhileConnecting.length = 0;

    if (wasActive || this.state.speakingIds.length > 0) {
      this.updateState({
        joined: false,
        connecting: false,
        micMuted: false,
        speakingIds: [],
      });
    }

    if (notifyServer && wasActive && socketClient.getConnected()) {
      socketClient.setVoiceState(false, false);
    }
  }

  private updateState(partial: Partial<VoiceUiState>): void {
    this.state = {
      ...this.state,
      ...partial,
    };
    for (const cb of this.listeners) {
      cb(this.state);
    }
  }

  private handleVoicePeers(peers: VoicePeerState[]): void {
    this.updateState({ peers });
    if (this.state.joined) {
      this.reconcilePeers(peers);
    }
  }

  private reconcilePeers(peers: VoicePeerState[]): void {
    if (!this.state.joined) {
      return;
    }
    const localId = socketClient.getSocketId();
    const activeRemoteIds = new Set<string>();

    for (const peer of peers) {
      if (peer.joined && peer.playerId !== localId) {
        activeRemoteIds.add(peer.playerId);
      }
    }

    for (const existingId of Array.from(this.peerConnections.keys())) {
      if (!activeRemoteIds.has(existingId)) {
        this.clearPeerRetryTimer(existingId);
        this.peerRetryCounts.delete(existingId);
        this.closePeer(existingId);
      }
    }

    for (const existingRetryId of Array.from(this.peerRetryTimers.keys())) {
      if (!activeRemoteIds.has(existingRetryId)) {
        this.clearPeerRetryTimer(existingRetryId);
        this.peerRetryCounts.delete(existingRetryId);
      }
    }

    for (const remoteId of activeRemoteIds) {
      if (!this.peerConnections.has(remoteId)) {
        this.ensurePeerConnection(remoteId);
        if (localId && localId < remoteId) {
          void this.createAndSendOffer(remoteId);
        }
      }
    }
  }

  private ensurePeerConnection(peerId: string): RTCPeerConnection {
    const existing = this.peerConnections.get(peerId);
    if (existing) {
      return existing;
    }

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peerConnections.set(peerId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate || !this.state.joined) {
        return;
      }
      socketClient.sendVoiceSignal(peerId, {
        type: 'ice',
        candidate: {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
        },
      });
    };

    pc.ontrack = (event) => {
      if (!this.state.joined || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.attachRemoteStream(peerId, stream);
    };

    pc.onconnectionstatechange = () => {
      if (this.peerConnections.get(peerId) !== pc) {
        return;
      }
      if (pc.connectionState === 'connected') {
        this.clearPeerRetryTimer(peerId);
        this.peerRetryCounts.delete(peerId);
        return;
      }
      if (pc.connectionState === 'failed') {
        const retries = this.peerRetryCounts.get(peerId) ?? 0;
        this.closePeer(peerId);
        const stillJoinedPeer = this.state.peers.some(
          (p) => p.joined && p.playerId === peerId
        );
        if (this.state.joined && stillJoinedPeer && retries < 1) {
          this.peerRetryCounts.set(peerId, retries + 1);
          this.clearPeerRetryTimer(peerId);
          const timer = setTimeout(() => {
            this.peerRetryTimers.delete(peerId);
            if (!this.state.joined) return;
            const activePeer = this.state.peers.some(
              (p) => p.joined && p.playerId === peerId
            );
            if (!activePeer || this.peerConnections.has(peerId)) return;
            this.ensurePeerConnection(peerId);
            void this.createAndSendOffer(peerId);
          }, 1000);
          this.peerRetryTimers.set(peerId, timer);
        }
      } else if (pc.connectionState === 'closed') {
        this.closePeer(peerId);
      }
    };

    return pc;
  }

  private async createAndSendOffer(peerId: string): Promise<void> {
    const pc = this.peerConnections.get(peerId);
    if (!pc || !this.state.joined) {
      return;
    }
    try {
      const offer = await pc.createOffer();
      if (!this.state.joined || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      await pc.setLocalDescription(offer);
      if (offer.sdp) {
        socketClient.sendVoiceSignal(peerId, {
          type: 'offer',
          sdp: offer.sdp,
        });
      }
    } catch {
      // Peer disconnect or transient negotiation race; ignore cleanly.
    }
  }

  private async handleVoiceSignal(payload: {
    fromId: string;
    signal: VoiceSignalPayload;
  }): Promise<void> {
    if (this.state.connecting) {
      this.queuedSignalsWhileConnecting.push(payload);
      return;
    }
    if (!this.state.joined) {
      return;
    }
    const { fromId, signal } = payload;
    if (!fromId || !signal || fromId === socketClient.getSocketId()) {
      return;
    }

    const pc =
      signal.type === 'offer'
        ? this.ensurePeerConnection(fromId)
        : this.peerConnections.get(fromId);

    try {
      if (signal.type === 'offer' && signal.sdp && pc) {
        const localId = socketClient.getSocketId();
        if (pc.signalingState !== 'stable') {
          // Deterministic tie-breaker: smaller ID keeps its own offer
          if (localId && localId < fromId) {
            return;
          }
          await pc.setLocalDescription({ type: 'rollback' });
        }

        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: 'offer', sdp: signal.sdp })
        );
        await this.flushPendingIce(fromId, pc);

        const answer = await pc.createAnswer();
        if (!this.state.joined || this.peerConnections.get(fromId) !== pc) {
          return;
        }
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          socketClient.sendVoiceSignal(fromId, {
            type: 'answer',
            sdp: answer.sdp,
          });
        }
      } else if (signal.type === 'answer' && signal.sdp && pc) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: signal.sdp })
          );
          await this.flushPendingIce(fromId, pc);
        }
      } else if (signal.type === 'ice' && signal.candidate) {
        if (!pc || !pc.remoteDescription) {
          const queue = this.pendingIceCandidates.get(fromId) ?? [];
          queue.push(signal.candidate);
          this.pendingIceCandidates.set(fromId, queue);
        } else {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      }
    } catch {
      // Ignore stale/out-of-order signaling errors on peer leave.
    }
  }

  private async flushPendingIce(
    peerId: string,
    pc: RTCPeerConnection
  ): Promise<void> {
    const queued = this.pendingIceCandidates.get(peerId);
    if (!queued || queued.length === 0) {
      return;
    }
    this.pendingIceCandidates.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates.
      }
    }
  }

  private attachRemoteStream(peerId: string, stream: MediaStream): void {
    this.remoteStreams.set(peerId, stream);

    if (typeof document !== 'undefined') {
      let audio = this.remoteAudioElements.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', '');
        audio.style.display = 'none';
        document.body?.appendChild(audio);
        this.remoteAudioElements.set(peerId, audio);
      }
      if (audio.srcObject !== stream) {
        audio.srcObject = stream;
      }
      void audio.play().catch(() => {});
    }

    this.attachRemoteAnalyser(peerId, stream);
  }

  private closePeer(peerId: string): void {
    const pc = this.peerConnections.get(peerId);
    if (pc) {
      this.peerConnections.delete(peerId);
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Ignore close errors.
      }
    }

    this.pendingIceCandidates.delete(peerId);
    this.remoteStreams.delete(peerId);

    const audio = this.remoteAudioElements.get(peerId);
    if (audio) {
      this.remoteAudioElements.delete(peerId);
      try {
        audio.pause();
        audio.srcObject = null;
        audio.remove();
      } catch {
        // Ignore DOM cleanup errors.
      }
    }

    const analyser = this.remoteAnalysers.get(peerId);
    if (analyser) {
      this.remoteAnalysers.delete(peerId);
      this.disconnectAnalyser(analyser);
    }
  }

  private clearPeerRetryTimer(peerId: string): void {
    const timer = this.peerRetryTimers.get(peerId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.peerRetryTimers.delete(peerId);
    }
  }

  private attachPointerUnlockListener(): void {
    if (typeof window === 'undefined' || this.pointerUnlockAttached) {
      return;
    }
    window.addEventListener('pointerdown', this.handlePointerUnlock, { passive: true });
    this.pointerUnlockAttached = true;
  }

  private detachPointerUnlockListener(): void {
    if (typeof window === 'undefined' || !this.pointerUnlockAttached) {
      return;
    }
    window.removeEventListener('pointerdown', this.handlePointerUnlock);
    this.pointerUnlockAttached = false;
  }

  private stopMediaStream(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore stop errors.
      }
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    if (!this.audioCtx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtxCtor) {
        return null;
      }
      try {
        this.audioCtx = new AudioCtxCtor();
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private unlockAudioForGesture(): void {
    this.ensureAudioContext();
    for (const audio of this.remoteAudioElements.values()) {
      void audio.play().catch(() => {});
    }
  }

  private createStreamAnalyser(stream: MediaStream): StreamAnalyser | null {
    const ctx = this.ensureAudioContext();
    if (!ctx || stream.getAudioTracks().length === 0) {
      return null;
    }
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);
      return {
        source,
        analyser,
        buffer: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
      };
    } catch {
      return null;
    }
  }

  private disconnectAnalyser(entry: StreamAnalyser): void {
    try {
      entry.source.disconnect();
      entry.analyser.disconnect();
    } catch {
      // Ignore audio node disconnect errors.
    }
  }

  private attachLocalAnalyser(stream: MediaStream): void {
    if (this.localAnalyser) {
      this.disconnectAnalyser(this.localAnalyser);
      this.localAnalyser = null;
    }
    this.localAnalyser = this.createStreamAnalyser(stream);
  }

  private attachRemoteAnalyser(peerId: string, stream: MediaStream): void {
    const existing = this.remoteAnalysers.get(peerId);
    if (existing) {
      this.disconnectAnalyser(existing);
      this.remoteAnalysers.delete(peerId);
    }
    const created = this.createStreamAnalyser(stream);
    if (created) {
      this.remoteAnalysers.set(peerId, created);
    }
  }

  private isAnalyserSpeaking(entry: StreamAnalyser): boolean {
    if (this.audioCtx && this.audioCtx.state !== 'running') {
      return false;
    }
    entry.analyser.getByteTimeDomainData(entry.buffer);
    let sumSq = 0;
    const len = entry.buffer.length;
    for (let i = 0; i < len; i++) {
      const norm = (entry.buffer[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / len);
    return rms > SPEAKING_RMS_THRESHOLD;
  }

  private startSpeakingDetection(): void {
    if (this.speakingTimer !== null) {
      return;
    }
    this.speakingTimer = setInterval(() => {
      if (!this.state.joined) {
        return;
      }

      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }

      const nextSpeaking: string[] = [];
      const localId = socketClient.getSocketId();
      if (localId && !this.state.micMuted && this.localAnalyser) {
        if (this.isAnalyserSpeaking(this.localAnalyser)) {
          nextSpeaking.push(localId);
        }
      }

      for (const [peerId, entry] of this.remoteAnalysers) {
        const peerState = this.state.peers.find((p) => p.playerId === peerId);
        if (peerState?.muted) {
          continue;
        }
        if (this.isAnalyserSpeaking(entry)) {
          nextSpeaking.push(peerId);
        }
      }

      if (!arraysEqual(nextSpeaking, this.state.speakingIds)) {
        this.updateState({ speakingIds: nextSpeaking });
      }
    }, SPEAKING_POLL_MS);
  }

  private stopSpeakingDetection(): void {
    if (this.speakingTimer !== null) {
      clearInterval(this.speakingTimer);
      this.speakingTimer = null;
    }

    if (this.localAnalyser) {
      this.disconnectAnalyser(this.localAnalyser);
      this.localAnalyser = null;
    }

    for (const entry of this.remoteAnalysers.values()) {
      this.disconnectAnalyser(entry);
    }
    this.remoteAnalysers.clear();

    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      void ctx.close().catch(() => {});
    }
  }
}

export const voiceChatManager = new VoiceChatManager();
