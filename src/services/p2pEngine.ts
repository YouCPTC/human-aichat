import {
  ChatMessage,
  ConnectionStatus,
  DevLogCategory,
  DevLogLevel,
  DevSettings,
  FileTransferStatus,
  LocalIdentity,
  StunProbeSummary,
  UserChatParams,
} from '../types';
import {
  computeFingerprintFromSpkiB64,
  computeInboxTopic,
  computeSignalingTopic,
  normalizeShortId,
  signPayload,
  verifyPayloadSignature,
} from './crypto';
import {SignalEnvelope, SignalingTransport} from './signaling';
import {saveFileBlob} from './storage';

const CHUNK_SIZE = 16 * 1024; // 16 KB safe WebRTC SCTP chunk size
const HEADER_BYTES = 40; // 36-byte ASCII fileId + 4-byte uint32 chunkIndex
const BUFFER_HIGH_WATER = 256 * 1024;
const BUFFER_LOW_WATER = 64 * 1024;
const CONNECT_TIMEOUT_MS = 22000;

export const FRIENDLY_CONNECT_ERROR = '对方可能不在线或网络受限，请稍后再试';

interface OutgoingFileTask {
  msgId: string;
  fileId: string;
  file: File;
  totalChunks: number;
  nextChunk: number;
  paused: boolean;
  pumping: boolean;
  completed: boolean;
}

interface IncomingFileTask {
  msgId: string;
  fileId: string;
  name: string;
  size: number;
  mime: string;
  totalChunks: number;
  chunks: Array<Uint8Array | undefined>;
  receivedCount: number;
  paused: boolean;
  completed: boolean;
}

type DataControlPacket =
  | {
      t: 'text';
      id: string;
      content: string;
      caption?: string;
      paramsSnapshot?: UserChatParams;
      createdAt: number;
    }
  | {t: 'footnote'; id: string; content: string; createdAt: number}
  | {t: 'placeholder'; text: string; sentAt: number}
  | {t: 'chat-params'; params: UserChatParams; sentAt: number}
  | {t: 'ack'; id: string}
  | {
      t: 'file-offer';
      msgId: string;
      fileId: string;
      name: string;
      size: number;
      mime: string;
      totalChunks: number;
      createdAt: number;
    }
  | {t: 'file-resume-req'; fileId: string; nextChunk: number}
  | {t: 'file-pause'; fileId: string}
  | {t: 'file-complete'; fileId: string};

export interface P2PEngineCallbacks {
  onStatusChange: (status: ConnectionStatus, friendlyError?: string | null) => void;
  onLog: (level: DevLogLevel, category: DevLogCategory, message: string) => void;
  onPeerVerified: (peerId: string, fingerprint: string) => void;
  onIncomingPeerBound: (peerId: string) => void;
  onIncomingMessage: (message: ChatMessage) => void;
  onRemotePlaceholder: (text: string) => void;
  onRemoteChatParams: (params: UserChatParams) => void;
  onFileProgress: (
    msgId: string,
    transferredChunks: number,
    totalChunks: number,
    status: FileTransferStatus,
    blobKey?: string
  ) => void;
  onStunProbeComplete: (summary: StunProbeSummary) => void;
  onFirewallWarning: (warning: string | null) => void;
}

function encodeChunkFrame(fileId: string, chunkIndex: number, data: Uint8Array): ArrayBuffer {
  const frame = new Uint8Array(HEADER_BYTES + data.byteLength);
  const idBytes = new TextEncoder().encode(fileId.slice(0, 36).padEnd(36, ' '));
  frame.set(idBytes, 0);
  const view = new DataView(frame.buffer);
  view.setUint32(36, chunkIndex, false);
  frame.set(data, HEADER_BYTES);
  return frame.buffer;
}

function decodeChunkFrame(buffer: ArrayBuffer): {
  fileId: string;
  chunkIndex: number;
  payload: Uint8Array;
} | null {
  if (buffer.byteLength < HEADER_BYTES) return null;
  const bytes = new Uint8Array(buffer);
  const fileId = new TextDecoder().decode(bytes.subarray(0, 36)).trim();
  const view = new DataView(buffer);
  const chunkIndex = view.getUint32(36, false);
  const payload = bytes.slice(HEADER_BYTES);
  return {fileId, chunkIndex, payload};
}

function parseCandidateInfo(candidateStr: string): {
  type: string;
  ip: string;
  port: string;
  isIPv6: boolean;
} | null {
  // Standard SDP candidate format: candidate:<foundation> <component> <protocol> <priority> <ip> <port> typ <type>
  const parts = candidateStr.trim().split(/\s+/);
  if (parts.length < 8) return null;
  const ip = parts[4];
  const port = parts[5];
  const typIdx = parts.indexOf('typ');
  const type = typIdx >= 0 && parts[typIdx + 1] ? parts[typIdx + 1] : 'unknown';
  return {
    type,
    ip,
    port,
    isIPv6: ip.includes(':'),
  };
}

export class P2PEngine {
  private identity: LocalIdentity;
  private settings: DevSettings;
  private callbacks: P2PEngineCallbacks;
  private signaling: SignalingTransport;

  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private activePeerId: string | null = null;
  private activeTopic: string | null = null;
  private targetInboxTopic: string | null = null;
  private sessionNonce = '';
  private remoteNonce: string | null = null;
  private peerSpkiB64: string | null = null;
  private peerFingerprint: string | null = null;
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private receivedMessageIds = new Set<string>();
  private helloTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private status: ConnectionStatus = 'disconnected';
  private manualDisconnect = false;
  private offerSent = false;

  private outgoingFiles = new Map<string, OutgoingFileTask>();
  private incomingFiles = new Map<string, IncomingFileTask>();

  constructor(identity: LocalIdentity, settings: DevSettings, callbacks: P2PEngineCallbacks) {
    this.identity = identity;
    this.settings = settings;
    this.callbacks = callbacks;
    this.signaling = new SignalingTransport(
      (envelope) => void this.handleSignalEnvelope(envelope),
      (level, cat, msg) => this.callbacks.onLog(level, cat, msg)
    );
    window.addEventListener('online', this.handleNetworkOnline);
    // Permanently subscribe to our own inbox topic so Chat clients only need our key to call us
    void computeInboxTopic(identity.shortId).then((inbox) => {
      this.signaling.setInboxTopic(inbox);
    });
  }

  public updateSettings(next: DevSettings) {
    this.settings = next;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getActivePeerId(): string | null {
    return this.activePeerId;
  }

  private setStatus(next: ConnectionStatus, friendlyError?: string | null) {
    this.status = next;
    this.callbacks.onStatusChange(next, friendlyError);
  }

  private handleNetworkOnline = () => {
    if (this.activePeerId && !this.manualDisconnect && this.status !== 'connected') {
      this.callbacks.onLog('info', 'ICE', '网络已恢复，自动尝试重建 P2P 会话');
      void this.connectToPeer(this.activePeerId);
    }
  };

  /**
   * Silently probes configured STUN servers on startup (or manually in Developer Mode)
   * to discover IPv6/IPv4 reflexive candidates and detect restrictive NAT / firewall conditions.
   */
  public async probeStunServers(): Promise<StunProbeSummary> {
    const enabledStuns = this.settings.stunServers.filter((s) => s.enabled && s.url.trim());
    const candidatesToTry =
      enabledStuns.length > 0
        ? this.settings.stunAutoRotate
          ? enabledStuns
          : [enabledStuns[0]]
        : [{id: 'fallback', url: 'stun:stun.l.google.com:19302', enabled: true}];

    for (const stun of candidatesToTry) {
      this.callbacks.onLog('info', 'STUN', `后台探测 STUN 服务器: ${stun.url}`);
      const probe = await this.probeSingleStun(stun.url);
      if (probe.ipv6Candidates.length > 0 || probe.ipv4Candidates.length > 0) {
        this.callbacks.onLog(
          'success',
          'STUN',
          `探测成功 (${stun.url}) — IPv6 映射 ${probe.ipv6Candidates.length} 条，IPv4 映射 ${probe.ipv4Candidates.length} 条`
        );
        if (probe.ipv6Candidates.length > 0) {
          this.callbacks.onLog('info', 'STUN', `发现本机 IPv6 候选: ${probe.ipv6Candidates.join(', ')}`);
        }
        if (probe.ipv4Candidates.length > 0) {
          this.callbacks.onLog('info', 'STUN', `发现本机 IPv4 映射: ${probe.ipv4Candidates.join(', ')}`);
        }
        this.callbacks.onStunProbeComplete(probe);
        if (probe.natTypeHint === 'restricted' && this.settings.firewallWarnEnabled) {
          this.callbacks.onFirewallWarning('检测到当前网络可能存在严格防火墙或对称 NAT，建议在高级设置中配置 TURN 凭据以提升连通率。');
        } else {
          this.callbacks.onFirewallWarning(null);
        }
        return probe;
      } else {
        this.callbacks.onLog('warn', 'STUN', `${stun.url} 未返回外网反射候选，${this.settings.stunAutoRotate ? '自动轮换下一个' : '停止探测'}`);
      }
    }

    const fallbackSummary: StunProbeSummary = {
      stunUrl: candidatesToTry[0]?.url || 'none',
      ipv6Candidates: [],
      ipv4Candidates: [],
      localCandidates: [],
      natTypeHint: 'restricted',
      probedAt: Date.now(),
    };
    this.callbacks.onStunProbeComplete(fallbackSummary);
    if (this.settings.firewallWarnEnabled) {
      this.callbacks.onLog('warn', 'FIREWALL', '所有 STUN 探测均未获取外网反射地址，UDP 可能受防火墙拦截');
      this.callbacks.onFirewallWarning('未检测到可用的公网打洞映射，当前网络可能限制 UDP 出站，可尝试配置 TURN 中继。');
    }
    return fallbackSummary;
  }

  private probeSingleStun(stunUrl: string): Promise<StunProbeSummary> {
    return new Promise((resolve) => {
      const ipv6Candidates = new Set<string>();
      const ipv4Candidates = new Set<string>();
      const localCandidates = new Set<string>();
      const srflxPorts = new Set<string>();

      let pc: RTCPeerConnection | null = null;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (pc) {
          try {
            pc.close();
          } catch {
            // ignore
          }
        }
        const natTypeHint: StunProbeSummary['natTypeHint'] =
          ipv6Candidates.size === 0 && ipv4Candidates.size === 0
            ? 'restricted'
            : srflxPorts.size > 2
            ? 'restricted'
            : 'normal';

        resolve({
          stunUrl,
          ipv6Candidates: Array.from(ipv6Candidates),
          ipv4Candidates: Array.from(ipv4Candidates),
          localCandidates: Array.from(localCandidates),
          natTypeHint,
          probedAt: Date.now(),
        });
      };

      const timer = window.setTimeout(finish, 2600);

      try {
        pc = new RTCPeerConnection({iceServers: [{urls: stunUrl}]});
        pc.createDataChannel('stun-probe');
        pc.onicecandidate = (evt) => {
          if (!evt.candidate) {
            window.clearTimeout(timer);
            finish();
            return;
          }
          const parsed = parseCandidateInfo(evt.candidate.candidate);
          if (!parsed) return;
          const endpoint = parsed.isIPv6 ? `[${parsed.ip}]:${parsed.port}` : `${parsed.ip}:${parsed.port}`;
          if (parsed.type === 'srflx') {
            srflxPorts.add(parsed.port);
            if (parsed.isIPv6) {
              ipv6Candidates.add(endpoint);
            } else {
              ipv4Candidates.add(endpoint);
            }
          } else if (parsed.type === 'host') {
            localCandidates.add(endpoint);
          }
        };
        pc.createOffer()
          .then((offer) => pc?.setLocalDescription(offer))
          .catch(() => {
            window.clearTimeout(timer);
            finish();
          });
      } catch {
        window.clearTimeout(timer);
        finish();
      }
    });
  }

  private buildRtcConfig(): RTCConfiguration {
    const iceServers: RTCIceServer[] = [];

    if (this.settings.routeMode !== 'relay') {
      const enabledStuns = this.settings.stunServers
        .filter((s) => s.enabled && s.url.trim())
        .map((s) => s.url.trim());
      if (enabledStuns.length > 0) {
        iceServers.push({
          urls: this.settings.stunAutoRotate ? enabledStuns : [enabledStuns[0]],
        });
      }
    }

    const turn = this.settings.turnConfig;
    const hasTurn = Boolean(turn.enabled && turn.urls.trim());
    if (hasTurn && this.settings.routeMode !== 'direct') {
      const urls = turn.urls
        .split(/[\n,]/)
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        const turnEntry: RTCIceServer = {urls};
        if (turn.username.trim()) turnEntry.username = turn.username.trim();
        if (turn.credential.trim()) turnEntry.credential = turn.credential.trim();
        iceServers.push(turnEntry);
        this.callbacks.onLog('info', 'TURN', `已装载中继配置 (${urls[0]})`);
      }
    } else if (this.settings.routeMode === 'relay' && !hasTurn) {
      this.callbacks.onLog('warn', 'TURN', '当前处于强制中继模式，但未配置有效 TURN 凭据');
    }

    const config: RTCConfiguration = {
      iceServers,
      iceCandidatePoolSize: 2,
    };

    if (this.settings.routeMode === 'relay') {
      config.iceTransportPolicy = 'relay';
    }

    return config;
  }

  public async connectToPeer(rawPeerId: string): Promise<void> {
    const peerId = normalizeShortId(rawPeerId);
    if (!peerId || peerId === this.identity.shortId) return;

    this.manualDisconnect = false;
    this.cleanupPeerConnectionOnly();
    this.clearTimers();

    this.activePeerId = peerId;
    this.sessionNonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.remoteNonce = null;
    this.peerSpkiB64 = null;
    this.peerFingerprint = null;
    this.offerSent = false;

    const [topic, inbox] = await Promise.all([
      computeSignalingTopic(this.identity.shortId, peerId),
      computeInboxTopic(peerId),
    ]);
    this.activeTopic = topic;
    this.targetInboxTopic = inbox;

    this.setStatus('connecting', null);
    this.callbacks.onLog(
      'info',
      'ICE',
      `单向呼叫目标 ${peerId}（模式: ${this.settings.routeMode}），共享主题哈希: ${topic}`
    );

    this.signaling.subscribe(topic);
    await this.sendSignedSignal('hello', undefined, [inbox]);

    // Broadcast hello periodically to both pair topic and target's inbox while connecting
    this.helloTimer = window.setInterval(() => {
      if (this.status === 'connecting' && this.activePeerId === peerId) {
        void this.sendSignedSignal('hello', undefined, this.targetInboxTopic ? [this.targetInboxTopic] : []);
      } else {
        this.clearHelloTimer();
      }
    }, 2200);

    // Human-friendly timeout if peer is offline or firewall blocks everything
    this.connectTimeoutTimer = window.setTimeout(() => {
      if (this.status === 'connecting' && this.activePeerId === peerId) {
        this.callbacks.onLog('error', 'ICE', `连接 ${peerId} 超时，直连与中继均未建立通道`);
        this.cleanupPeerConnectionOnly();
        this.clearHelloTimer();
        this.setStatus('disconnected', FRIENDLY_CONNECT_ERROR);
      }
    }, CONNECT_TIMEOUT_MS);
  }

  public disconnect(notifyPeer = true) {
    this.manualDisconnect = true;
    if (notifyPeer && this.activePeerId && this.activeTopic) {
      void this.sendSignedSignal('bye');
    }
    this.clearTimers();
    this.cleanupPeerConnectionOnly();
    this.signaling.unsubscribe();
    this.activePeerId = null;
    this.activeTopic = null;
    this.targetInboxTopic = null;
    this.setStatus('disconnected', null);
    this.callbacks.onLog('info', 'ICE', '已主动断开当前会话连接');
  }

  private clearHelloTimer() {
    if (this.helloTimer !== null) {
      window.clearInterval(this.helloTimer);
      this.helloTimer = null;
    }
  }

  private clearTimers() {
    this.clearHelloTimer();
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private cleanupPeerConnectionOnly() {
    this.pendingIceCandidates = [];
    if (this.dc) {
      try {
        this.dc.onopen = null;
        this.dc.onmessage = null;
        this.dc.onclose = null;
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.onicecandidate = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.onconnectionstatechange = null;
        this.pc.ondatachannel = null;
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
  }

  private async sendSignedSignal(
    type: SignalEnvelope['type'],
    extra?: {sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit},
    extraTopics: string[] = []
  ) {
    if (!this.activePeerId || !this.activeTopic) return;
    const packetId = `${this.identity.shortId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const envelope: SignalEnvelope = {
      packetId,
      topic: this.activeTopic,
      from: this.identity.shortId,
      to: this.activePeerId,
      type,
      nonce: this.sessionNonce,
      sentAt: Date.now(),
      ...extra,
    };

    if (type === 'hello' || type === 'offer' || type === 'answer') {
      envelope.spkiB64 = this.identity.publicKeySpkiB64;
      const signText = `${envelope.from}|${envelope.to}|${envelope.type}|${envelope.nonce}`;
      envelope.signature = await signPayload(this.identity.keyPair.privateKey, signText);
    }

    this.signaling.publish(envelope, extraTopics);
  }

  private async verifyPeerEnvelope(envelope: SignalEnvelope): Promise<boolean> {
    if (!envelope.spkiB64 || !envelope.signature) return false;
    const signText = `${envelope.from}|${envelope.to}|${envelope.type}|${envelope.nonce}`;
    const valid = await verifyPayloadSignature(envelope.spkiB64, signText, envelope.signature);
    if (!valid) {
      this.callbacks.onLog('error', 'CRYPTO', `拒绝来自 ${envelope.from} 的无效公钥签名包`);
      return false;
    }
    if (this.peerSpkiB64 !== envelope.spkiB64) {
      this.peerSpkiB64 = envelope.spkiB64;
      this.peerFingerprint = await computeFingerprintFromSpkiB64(envelope.spkiB64);
      this.callbacks.onLog('success', 'CRYPTO', `对方公钥指纹校验通过: ${this.peerFingerprint}`);
    }
    return true;
  }

  private createPeerConnection(): RTCPeerConnection {
    this.cleanupPeerConnectionOnly();
    const config = this.buildRtcConfig();
    const pc = new RTCPeerConnection(config);
    this.pc = pc;

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      const parsed = parseCandidateInfo(evt.candidate.candidate);
      if (parsed) {
        if (this.settings.routeMode === 'direct' && parsed.type === 'relay') {
          this.callbacks.onLog('info', 'ICE', '强制直连模式：已过滤 relay 候选');
          return;
        }
        const proto = parsed.isIPv6 ? 'IPv6' : 'IPv4';
        this.callbacks.onLog(
          'info',
          'ICE',
          `本地候选 [${parsed.type}/${proto}] ${parsed.isIPv6 ? `[${parsed.ip}]` : parsed.ip}:${parsed.port}`
        );
      }
      void this.sendSignedSignal('ice', {candidate: evt.candidate.toJSON()});
    };

    pc.onicecandidateerror = (evt) => {
      const code = evt.errorCode;
      if (code === 401 || code === 403 || code === 437 || code === 508) {
        this.callbacks.onLog(
          'warn',
          'TURN',
          `TURN 中继响应错误 (${code}: ${evt.errorText || 'quota/auth'})，已静默降级`
        );
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      this.callbacks.onLog('info', 'ICE', `ICE 通道状态变更: ${state}`);
      if (state === 'connected' || state === 'completed') {
        void this.logSelectedCandidatePair(pc);
      } else if (state === 'failed') {
        this.callbacks.onLog('warn', 'ICE', 'ICE 打洞失败，准备尝试重新协商');
        if (this.activePeerId && !this.manualDisconnect) {
          this.scheduleAutoReconnect();
        }
      } else if (state === 'disconnected' && !this.manualDisconnect) {
        this.setStatus('connecting', null);
        this.scheduleAutoReconnect();
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'failed' && !this.manualDisconnect) {
        this.scheduleAutoReconnect();
      } else if (state === 'closed' && !this.manualDisconnect && this.status === 'connected') {
        this.setStatus('disconnected', null);
      }
    };

    pc.ondatachannel = (evt) => {
      this.attachDataChannel(evt.channel);
    };

    return pc;
  }

  private async logSelectedCandidatePair(pc: RTCPeerConnection) {
    try {
      const stats = await pc.getStats();
      stats.forEach((report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
          const local = stats.get(report.localCandidateId);
          const remote = stats.get(report.remoteCandidateId);
          if (local && remote) {
            const localAddr = local.address || local.ip || 'hidden';
            const remoteAddr = remote.address || remote.ip || 'hidden';
            const viaRelay = local.candidateType === 'relay' || remote.candidateType === 'relay';
            this.callbacks.onLog(
              'success',
              viaRelay ? 'TURN' : 'ICE',
              `已选定传输路径 (${viaRelay ? 'TURN 中继' : 'P2P 直连'}): ${local.candidateType}(${localAddr}:${local.port}) <-> ${remote.candidateType}(${remoteAddr}:${remote.port})`
            );
          }
        }
      });
    } catch {
      // Ignore stats error on browsers with restricted RTCPeerConnection stats
    }
  }

  private scheduleAutoReconnect() {
    if (this.reconnectTimer !== null || !this.activePeerId || this.manualDisconnect) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.activePeerId && !this.manualDisconnect && this.status !== 'connected') {
        this.callbacks.onLog('info', 'ICE', `触发断线自动重连 -> ${this.activePeerId}`);
        void this.connectToPeer(this.activePeerId);
      }
    }, 3500);
  }

  private attachDataChannel(channel: RTCDataChannel) {
    this.dc = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = BUFFER_LOW_WATER;

    channel.onopen = () => {
      this.clearTimers();
      this.setStatus('connected', null);
      this.callbacks.onLog('success', 'CRYPTO', 'DTLS 端到端加密数据通道已就绪');
      if (this.activePeerId && this.peerFingerprint) {
        this.callbacks.onPeerVerified(this.activePeerId, this.peerFingerprint);
      }
      // Resume any interrupted file transfers automatically on reconnect
      this.requestPendingFileResumes();
    };

    channel.onclose = () => {
      if (!this.manualDisconnect && this.status === 'connected') {
        this.callbacks.onLog('warn', 'ICE', '数据通道已关闭，尝试自动恢复会话');
        this.setStatus('connecting', null);
        this.scheduleAutoReconnect();
      }
    };

    channel.onerror = () => {
      this.callbacks.onLog('warn', 'ICE', '数据通道发生传输异常');
    };

    channel.onmessage = (evt) => {
      if (typeof evt.data === 'string') {
        void this.handleControlPacket(evt.data);
      } else if (evt.data instanceof ArrayBuffer) {
        void this.handleBinaryChunk(evt.data);
      } else if (evt.data instanceof Blob) {
        void evt.data.arrayBuffer().then((buf) => this.handleBinaryChunk(buf));
      }
    };
  }

  private async handleSignalEnvelope(envelope: SignalEnvelope) {
    if (envelope.to !== this.identity.shortId || !envelope.from) return;

    // One-way incoming call support:
    // If a Chat client calls our fixed API key while we are idle (or disconnected/waiting),
    // automatically verify & bind to the caller so AI-side needs ZERO key entry!
    if (
      envelope.type === 'hello' &&
      (envelope.from !== this.activePeerId || !this.activeTopic || this.status === 'disconnected')
    ) {
      if (this.status === 'connected') {
        this.callbacks.onLog('info', 'MQTT', `收到其他客户端 ${envelope.from} 的呼叫，当前会话忙碌`);
        return;
      }
      const ok = await this.verifyPeerEnvelope(envelope);
      if (!ok) return;

      const callerId = normalizeShortId(envelope.from);
      this.manualDisconnect = false;
      this.cleanupPeerConnectionOnly();
      this.clearTimers();

      this.activePeerId = callerId;
      this.sessionNonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      this.remoteNonce = null;
      this.offerSent = false;

      const [topic, callerInbox] = await Promise.all([
        computeSignalingTopic(this.identity.shortId, callerId),
        computeInboxTopic(callerId),
      ]);
      this.activeTopic = topic;
      this.targetInboxTopic = callerInbox;
      this.signaling.subscribe(topic);

      this.setStatus('connecting', null);
      this.callbacks.onLog('success', 'MQTT', `收到来自 ${callerId} 的单向连接请求，自动接入握手`);
      this.callbacks.onIncomingPeerBound(callerId);
    }

    if (!this.activePeerId || envelope.from !== this.activePeerId) return;

    if (envelope.type === 'bye') {
      this.callbacks.onLog('info', 'MQTT', `对方 ${envelope.from} 已断开连接`);
      this.clearTimers();
      this.cleanupPeerConnectionOnly();
      this.setStatus('disconnected', null);
      return;
    }

    if (envelope.type === 'hello') {
      const ok = await this.verifyPeerEnvelope(envelope);
      if (!ok) return;

      const isNewPeerSession = this.remoteNonce !== envelope.nonce;
      this.remoteNonce = envelope.nonce;

      const isInitiator = this.identity.shortId.localeCompare(this.activePeerId) < 0;

      if (isInitiator) {
        if (!this.pc || isNewPeerSession || !this.offerSent) {
          this.callbacks.onLog('info', 'ICE', `双方握手命中，本端 (${this.identity.shortId}) 发起 Offer`);
          this.offerSent = true;
          const pc = this.createPeerConnection();
          const dc = pc.createDataChannel('directlink-data', {ordered: true});
          this.attachDataChannel(dc);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await this.sendSignedSignal('offer', {sdp: offer});
        }
      } else {
        if (isNewPeerSession) {
          this.callbacks.onLog('info', 'ICE', `收到 ${envelope.from} 握手请求，回应公钥并等待 Offer`);
          await this.sendSignedSignal(
            'hello',
            undefined,
            this.targetInboxTopic ? [this.targetInboxTopic] : []
          );
        }
      }
      return;
    }

    if (envelope.type === 'offer' && envelope.sdp) {
      const ok = await this.verifyPeerEnvelope(envelope);
      if (!ok) return;

      this.remoteNonce = envelope.nonce;
      this.callbacks.onLog('info', 'ICE', `收到 ${envelope.from} 的 SDP Offer，生成 Answer`);
      const pc = this.createPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(envelope.sdp));
      await this.flushPendingIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.sendSignedSignal('answer', {sdp: answer});
      return;
    }

    if (envelope.type === 'answer' && envelope.sdp) {
      const ok = await this.verifyPeerEnvelope(envelope);
      if (!ok) return;

      if (!this.pc || this.pc.signalingState !== 'have-local-offer') return;
      this.callbacks.onLog('info', 'ICE', `收到 ${envelope.from} 的 SDP Answer，开始打洞连通`);
      await this.pc.setRemoteDescription(new RTCSessionDescription(envelope.sdp));
      await this.flushPendingIce();
      return;
    }

    if (envelope.type === 'ice' && envelope.candidate) {
      if (this.settings.routeMode === 'direct' && envelope.candidate.candidate?.includes(' typ relay')) {
        return;
      }
      if (this.pc && this.pc.remoteDescription) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(envelope.candidate));
        } catch {
          // Ignore stale ICE candidate from previous negotiation
        }
      } else {
        this.pendingIceCandidates.push(envelope.candidate);
      }
    }
  }

  private async flushPendingIce() {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queued = [...this.pendingIceCandidates];
    this.pendingIceCandidates = [];
    for (const cand of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale candidates
      }
    }
  }

  public sendTextMessage(message: ChatMessage): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const packet: DataControlPacket = {
      t: 'text',
      id: message.id,
      content: message.content,
      caption: message.caption,
      paramsSnapshot: message.paramsSnapshot,
      createdAt: message.createdAt,
    };
    this.dc.send(JSON.stringify(packet));
    return true;
  }

  public sendFootnoteMessage(message: ChatMessage): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const packet: DataControlPacket = {
      t: 'footnote',
      id: message.id,
      content: message.content,
      createdAt: message.createdAt,
    };
    this.dc.send(JSON.stringify(packet));
    return true;
  }

  public sendRemotePlaceholder(text: string): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const packet: DataControlPacket = {
      t: 'placeholder',
      text,
      sentAt: Date.now(),
    };
    this.dc.send(JSON.stringify(packet));
    return true;
  }

  public sendChatParams(params: UserChatParams): boolean {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const packet: DataControlPacket = {
      t: 'chat-params',
      params,
      sentAt: Date.now(),
    };
    this.dc.send(JSON.stringify(packet));
    return true;
  }

  public async sendFile(file: File, msgId: string): Promise<ChatMessage | null> {
    if (!this.dc || this.dc.readyState !== 'open' || !this.activePeerId) return null;

    const fileId = `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    const blobKey = `sent_${fileId}`;

    // Save local copy in IndexedDB so user can reopen/download even after reload
    await saveFileBlob(blobKey, file, file.name, file.type || 'application/octet-stream');

    const msg: ChatMessage = {
      id: msgId,
      peerId: this.activePeerId,
      direction: 'out',
      kind: 'file',
      content: file.name,
      createdAt: Date.now(),
      file: {
        fileId,
        name: file.name,
        size: file.size,
        mime: file.type || 'application/octet-stream',
        totalChunks,
        transferredChunks: 0,
        status: 'transferring',
        blobKey,
      },
    };

    const task: OutgoingFileTask = {
      msgId,
      fileId,
      file,
      totalChunks,
      nextChunk: 0,
      paused: false,
      pumping: false,
      completed: false,
    };
    this.outgoingFiles.set(fileId, task);

    const offerPacket: DataControlPacket = {
      t: 'file-offer',
      msgId,
      fileId,
      name: file.name,
      size: file.size,
      mime: file.type || 'application/octet-stream',
      totalChunks,
      createdAt: msg.createdAt,
    };
    this.dc.send(JSON.stringify(offerPacket));
    this.callbacks.onLog('info', 'FILE', `开始分块发送文件: ${file.name} (${totalChunks} 块)`);

    void this.pumpOutgoingFile(task);
    return msg;
  }

  public togglePauseFile(fileId: string) {
    const outTask = this.outgoingFiles.get(fileId);
    if (outTask && !outTask.completed) {
      outTask.paused = !outTask.paused;
      this.callbacks.onFileProgress(
        outTask.msgId,
        outTask.nextChunk,
        outTask.totalChunks,
        outTask.paused ? 'paused' : 'transferring'
      );
      if (!outTask.paused) {
        void this.pumpOutgoingFile(outTask);
      } else if (this.dc?.readyState === 'open') {
        this.dc.send(JSON.stringify({t: 'file-pause', fileId} satisfies DataControlPacket));
      }
      return;
    }

    const inTask = this.incomingFiles.get(fileId);
    if (inTask && !inTask.completed) {
      inTask.paused = !inTask.paused;
      this.callbacks.onFileProgress(
        inTask.msgId,
        inTask.receivedCount,
        inTask.totalChunks,
        inTask.paused ? 'paused' : 'transferring'
      );
      if (this.dc?.readyState === 'open') {
        if (inTask.paused) {
          this.dc.send(JSON.stringify({t: 'file-pause', fileId} satisfies DataControlPacket));
        } else {
          this.dc.send(
            JSON.stringify({
              t: 'file-resume-req',
              fileId,
              nextChunk: this.findFirstMissingChunk(inTask),
            } satisfies DataControlPacket)
          );
        }
      }
    }
  }

  private findFirstMissingChunk(task: IncomingFileTask): number {
    for (let i = 0; i < task.totalChunks; i++) {
      if (!task.chunks[i]) return i;
    }
    return task.totalChunks;
  }

  private requestPendingFileResumes() {
    if (!this.dc || this.dc.readyState !== 'open') return;
    for (const task of this.incomingFiles.values()) {
      if (!task.completed && !task.paused) {
        const nextChunk = this.findFirstMissingChunk(task);
        this.dc.send(
          JSON.stringify({
            t: 'file-resume-req',
            fileId: task.fileId,
            nextChunk,
          } satisfies DataControlPacket)
        );
        this.callbacks.onLog('info', 'FILE', `请求断点续传 ${task.name}，从第 ${nextChunk} 块继续`);
      }
    }
  }

  private async pumpOutgoingFile(task: OutgoingFileTask) {
    if (task.pumping || task.paused || task.completed) return;
    task.pumping = true;

    try {
      while (task.nextChunk < task.totalChunks) {
        if (task.paused || !this.dc || this.dc.readyState !== 'open') {
          if (!task.paused) {
            this.callbacks.onFileProgress(task.msgId, task.nextChunk, task.totalChunks, 'paused');
          }
          return;
        }

        if (this.dc.bufferedAmount > BUFFER_HIGH_WATER) {
          await this.waitForBufferLow(this.dc);
          if (task.paused || !this.dc || this.dc.readyState !== 'open') return;
        }

        const start = task.nextChunk * CHUNK_SIZE;
        const end = Math.min(task.file.size, start + CHUNK_SIZE);
        const sliceBuffer = await task.file.slice(start, end).arrayBuffer();
        const frame = encodeChunkFrame(task.fileId, task.nextChunk, new Uint8Array(sliceBuffer));
        this.dc.send(frame);

        task.nextChunk += 1;
        if (task.nextChunk % 4 === 0 || task.nextChunk === task.totalChunks) {
          this.callbacks.onFileProgress(
            task.msgId,
            task.nextChunk,
            task.totalChunks,
            task.nextChunk === task.totalChunks ? 'completed' : 'transferring'
          );
        }
      }

      task.completed = true;
      if (this.dc && this.dc.readyState === 'open') {
        this.dc.send(JSON.stringify({t: 'file-complete', fileId: task.fileId} satisfies DataControlPacket));
      }
      this.callbacks.onFileProgress(task.msgId, task.totalChunks, task.totalChunks, 'completed');
      this.callbacks.onLog('success', 'FILE', `文件发送完成: ${task.file.name}`);
    } catch {
      this.callbacks.onFileProgress(task.msgId, task.nextChunk, task.totalChunks, 'failed');
    } finally {
      task.pumping = false;
    }
  }

  private waitForBufferLow(dc: RTCDataChannel): Promise<void> {
    return new Promise((resolve) => {
      if (dc.bufferedAmount <= BUFFER_LOW_WATER || dc.readyState !== 'open') {
        resolve();
        return;
      }
      const onLow = () => {
        dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      };
      dc.addEventListener('bufferedamountlow', onLow);
      window.setTimeout(() => {
        dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      }, 250);
    });
  }

  private async handleControlPacket(raw: string) {
    if (!this.activePeerId) return;
    let packet: DataControlPacket;
    try {
      packet = JSON.parse(raw) as DataControlPacket;
    } catch {
      return;
    }

    if (packet.t === 'text') {
      if (this.receivedMessageIds.has(packet.id)) return;
      this.receivedMessageIds.add(packet.id);
      const msg: ChatMessage = {
        id: packet.id,
        peerId: this.activePeerId,
        direction: 'in',
        kind: 'text',
        content: packet.content,
        caption: packet.caption,
        paramsSnapshot: packet.paramsSnapshot,
        createdAt: packet.createdAt || Date.now(),
      };
      this.callbacks.onIncomingMessage(msg);
      if (packet.paramsSnapshot) {
        this.callbacks.onRemoteChatParams(packet.paramsSnapshot);
      }
      if (this.dc?.readyState === 'open') {
        this.dc.send(JSON.stringify({t: 'ack', id: packet.id} satisfies DataControlPacket));
      }
      return;
    }

    if (packet.t === 'footnote') {
      if (this.receivedMessageIds.has(packet.id)) return;
      this.receivedMessageIds.add(packet.id);
      const msg: ChatMessage = {
        id: packet.id,
        peerId: this.activePeerId,
        direction: 'system',
        kind: 'footnote',
        content: packet.content,
        createdAt: packet.createdAt || Date.now(),
      };
      this.callbacks.onIncomingMessage(msg);
      return;
    }

    if (packet.t === 'placeholder') {
      this.callbacks.onRemotePlaceholder(packet.text);
      return;
    }

    if (packet.t === 'chat-params') {
      this.callbacks.onRemoteChatParams(packet.params);
      return;
    }

    if (packet.t === 'file-offer') {
      if (this.incomingFiles.has(packet.fileId)) return;
      const task: IncomingFileTask = {
        msgId: packet.msgId,
        fileId: packet.fileId,
        name: packet.name,
        size: packet.size,
        mime: packet.mime,
        totalChunks: packet.totalChunks,
        chunks: new Array(packet.totalChunks),
        receivedCount: 0,
        paused: false,
        completed: false,
      };
      this.incomingFiles.set(packet.fileId, task);

      const msg: ChatMessage = {
        id: packet.msgId,
        peerId: this.activePeerId,
        direction: 'in',
        kind: 'file',
        content: packet.name,
        createdAt: packet.createdAt || Date.now(),
        file: {
          fileId: packet.fileId,
          name: packet.name,
          size: packet.size,
          mime: packet.mime,
          totalChunks: packet.totalChunks,
          transferredChunks: 0,
          status: 'transferring',
        },
      };
      this.callbacks.onIncomingMessage(msg);
      this.callbacks.onLog('info', 'FILE', `开始接收文件: ${packet.name} (${packet.totalChunks} 块)`);
      return;
    }

    if (packet.t === 'file-pause') {
      const outTask = this.outgoingFiles.get(packet.fileId);
      if (outTask && !outTask.completed) {
        outTask.paused = true;
        this.callbacks.onFileProgress(outTask.msgId, outTask.nextChunk, outTask.totalChunks, 'paused');
      }
      const inTask = this.incomingFiles.get(packet.fileId);
      if (inTask && !inTask.completed) {
        inTask.paused = true;
        this.callbacks.onFileProgress(inTask.msgId, inTask.receivedCount, inTask.totalChunks, 'paused');
      }
      return;
    }

    if (packet.t === 'file-resume-req') {
      const outTask = this.outgoingFiles.get(packet.fileId);
      if (outTask && !outTask.completed) {
        outTask.paused = false;
        outTask.nextChunk = Math.max(0, Math.min(packet.nextChunk, outTask.totalChunks));
        this.callbacks.onLog('info', 'FILE', `响应断点续传请求: ${outTask.file.name} @ 块 #${outTask.nextChunk}`);
        this.callbacks.onFileProgress(outTask.msgId, outTask.nextChunk, outTask.totalChunks, 'transferring');
        void this.pumpOutgoingFile(outTask);
      }
      return;
    }

    if (packet.t === 'file-complete') {
      const inTask = this.incomingFiles.get(packet.fileId);
      if (inTask && !inTask.completed && inTask.receivedCount >= inTask.totalChunks) {
        await this.finalizeIncomingFile(inTask);
      }
    }
  }

  private async handleBinaryChunk(buffer: ArrayBuffer) {
    const decoded = decodeChunkFrame(buffer);
    if (!decoded) return;
    const task = this.incomingFiles.get(decoded.fileId);
    if (!task || task.completed) return;

    if (decoded.chunkIndex < task.totalChunks && !task.chunks[decoded.chunkIndex]) {
      task.chunks[decoded.chunkIndex] = decoded.payload;
      task.receivedCount += 1;
    }

    if (task.receivedCount >= task.totalChunks) {
      await this.finalizeIncomingFile(task);
    } else if (task.receivedCount % 4 === 0) {
      this.callbacks.onFileProgress(task.msgId, task.receivedCount, task.totalChunks, 'transferring');
    }
  }

  private async finalizeIncomingFile(task: IncomingFileTask) {
    if (task.completed) return;
    task.completed = true;
    const orderedParts: BlobPart[] = task.chunks
      .filter((c): c is Uint8Array => Boolean(c))
      .map((c) => c.slice().buffer);
    const blob = new Blob(orderedParts, {type: task.mime});
    const blobKey = `recv_${task.fileId}`;
    await saveFileBlob(blobKey, blob, task.name, task.mime);
    this.callbacks.onFileProgress(
      task.msgId,
      task.totalChunks,
      task.totalChunks,
      'completed',
      blobKey
    );
    this.callbacks.onLog('success', 'FILE', `文件接收并持久化完成: ${task.name}`);
  }

  public destroy() {
    this.manualDisconnect = true;
    this.clearTimers();
    window.removeEventListener('online', this.handleNetworkOnline);
    this.cleanupPeerConnectionOnly();
    this.signaling.destroy();
  }
}
