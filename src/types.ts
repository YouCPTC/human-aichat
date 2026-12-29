export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export type RouteMode = 'auto' | 'direct' | 'relay';
export type ViewRole = 'user' | 'ai';

export interface StunServerConfig {
  id: string;
  url: string;
  enabled: boolean;
}

export interface TurnServerConfig {
  enabled: boolean;
  urls: string;
  username: string;
  credential: string;
}

export interface DevSettings {
  unlocked: boolean;
  viewRole: ViewRole;
  stunServers: StunServerConfig[];
  stunAutoRotate: boolean;
  turnConfig: TurnServerConfig;
  routeMode: RouteMode;
  firewallWarnEnabled: boolean;
}

export type DevLogLevel = 'info' | 'warn' | 'error' | 'success';
export type DevLogCategory = 'STUN' | 'MQTT' | 'ICE' | 'CRYPTO' | 'TURN' | 'FILE' | 'FIREWALL';

export interface DevLogEntry {
  id: string;
  time: number;
  level: DevLogLevel;
  category: DevLogCategory;
  message: string;
}

export type FileTransferStatus = 'pending' | 'transferring' | 'paused' | 'completed' | 'failed';

export interface FileMetadata {
  fileId: string;
  name: string;
  size: number;
  mime: string;
  totalChunks: number;
  transferredChunks: number;
  status: FileTransferStatus;
  blobKey?: string;
}

export type AiComposeMode = 'reply' | 'footnote' | 'placeholder';

export type ModelPreset = 'standard' | 'thinking' | 'fast' | 'creative';
export type VerbosityLevel = 'concise' | 'balanced' | 'detailed';

export interface UserChatParams {
  modelPreset: ModelPreset;
  temperature: number;
  verbosity: VerbosityLevel;
  deepThink: boolean;
  preferCode: boolean;
  systemPrompt: string;
}

export const DEFAULT_USER_CHAT_PARAMS: UserChatParams = {
  modelPreset: 'standard',
  temperature: 0.7,
  verbosity: 'balanced',
  deepThink: false,
  preferCode: false,
  systemPrompt: '',
};

export interface ChatMessage {
  id: string;
  peerId: string;
  direction: 'in' | 'out' | 'system';
  kind: 'text' | 'file' | 'footnote';
  content: string;
  caption?: string;
  paramsSnapshot?: UserChatParams;
  file?: FileMetadata;
  createdAt: number;
}

export interface SavedEndpoint {
  apiKey: string;
  label: string;
  lastUsedAt: number;
}

export interface PeerSession {
  peerId: string;
  peerFingerprint?: string;
  verifiedAt?: number;
  lastMessagePreview: string;
  lastActiveAt: number;
  unreadCount: number;
}

export interface StoredIdentityRecord {
  slot: string;
  shortId: string;
  keyPair: CryptoKeyPair;
  publicKeySpkiB64: string;
  fingerprint: string;
  createdAt: number;
}

export interface LocalIdentity {
  slot: string;
  shortId: string;
  keyPair: CryptoKeyPair;
  publicKeySpkiB64: string;
  fingerprint: string;
  isSecondaryTab: boolean;
}

export interface StunProbeSummary {
  stunUrl: string;
  ipv6Candidates: string[];
  ipv4Candidates: string[];
  localCandidates: string[];
  natTypeHint: 'normal' | 'restricted' | 'unknown';
  probedAt: number;
}
