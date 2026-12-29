import {
  ChatMessage,
  DevSettings,
  LocalIdentity,
  PeerSession,
  SavedEndpoint,
  StoredIdentityRecord,
} from '../types';
import {
  computeFingerprintFromSpkiB64,
  exportPublicKeySpkiB64,
  generateIdentityKeyPair,
  generateShortId,
} from './crypto';

const DB_NAME = 'directlink_local_db';
const DB_VERSION = 1;
const DEV_SETTINGS_KEY = 'directlink_dev_settings_v1';
const TAB_SLOT_KEY = 'directlink_tab_identity_slot';
const SAVED_ENDPOINTS_KEY = 'directlink_saved_endpoints_v1';
const LAST_ENDPOINT_KEY = 'directlink_last_endpoint_v1';

export const DEFAULT_DEV_SETTINGS: DevSettings = {
  unlocked: false,
  viewRole: 'user',
  stunServers: [
    {id: 'stun-google-1', url: 'stun:stun.l.google.com:19302', enabled: true},
    {id: 'stun-cf', url: 'stun:stun.cloudflare.com:3478', enabled: true},
    {id: 'stun-google-2', url: 'stun:stun1.l.google.com:19302', enabled: true},
    {id: 'stun-miwifi', url: 'stun:stun.miwifi.com:3478', enabled: true},
    {id: 'stun-nextcloud', url: 'stun:stun.nextcloud.com:443', enabled: true},
  ],
  stunAutoRotate: true,
  turnConfig: {
    enabled: false,
    urls: '',
    username: '',
    credential: '',
  },
  routeMode: 'auto',
  firewallWarnEnabled: true,
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('identity')) {
        db.createObjectStore('identity', {keyPath: 'slot'});
      }
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', {keyPath: 'peerId'});
      }
      if (!db.objectStoreNames.contains('messages')) {
        const msgStore = db.createObjectStore('messages', {keyPath: 'id'});
        msgStore.createIndex('byPeer', 'peerId', {unique: false});
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', {keyPath: 'blobKey'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getStoredIdentity(slot: string): Promise<StoredIdentityRecord | undefined> {
  const db = await openDB();
  const tx = db.transaction('identity', 'readonly');
  return idbRequest(tx.objectStore('identity').get(slot));
}

async function putStoredIdentity(record: StoredIdentityRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('identity', 'readwrite');
  await idbRequest(tx.objectStore('identity').put(record));
}

/**
 * Checks if another open tab in the same browser is already using the primary slot.
 * If yes, this tab uses a distinct secondary slot so two tabs on one device get
 * two unique 8-character IDs and can test real P2P chat directly.
 */
function checkIfPrimarySlotInUse(tabUid: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof BroadcastChannel === 'undefined') {
      resolve(false);
      return;
    }
    const ch = new BroadcastChannel('directlink_slot_arbitration');
    let claimed = false;
    const timer = window.setTimeout(() => {
      ch.close();
      resolve(claimed);
    }, 110);

    ch.onmessage = (evt) => {
      if (evt.data?.type === 'slot-claimed' && evt.data.slot === 'primary' && evt.data.from !== tabUid) {
        claimed = true;
        window.clearTimeout(timer);
        ch.close();
        resolve(true);
      }
    };
    ch.postMessage({type: 'probe-slot', slot: 'primary', from: tabUid});
  });
}

export function registerSlotOwnership(slot: string, tabUid: string): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const ch = new BroadcastChannel('directlink_slot_arbitration');
  ch.onmessage = (evt) => {
    if (evt.data?.type === 'probe-slot' && evt.data.slot === slot && evt.data.from !== tabUid) {
      ch.postMessage({type: 'slot-claimed', slot, from: tabUid});
    }
  };
  return () => ch.close();
}

export async function initializeLocalIdentity(tabUid: string): Promise<LocalIdentity> {
  let slot = sessionStorage.getItem(TAB_SLOT_KEY);
  let isSecondaryTab = false;

  if (!slot) {
    const primaryBusy = await checkIfPrimarySlotInUse(tabUid);
    if (primaryBusy) {
      slot = `tab_${generateShortId(6)}`;
      isSecondaryTab = true;
    } else {
      slot = 'primary';
    }
    sessionStorage.setItem(TAB_SLOT_KEY, slot);
  } else {
    isSecondaryTab = slot !== 'primary';
  }

  let stored = await getStoredIdentity(slot);
  // Ensure token matches API-key style format (dl-live-...)
  if (!stored || !stored.shortId.startsWith('dl-')) {
    const shortId = generateShortId();
    const keyPair = await generateIdentityKeyPair();
    const publicKeySpkiB64 = await exportPublicKeySpkiB64(keyPair.publicKey);
    const fingerprint = await computeFingerprintFromSpkiB64(publicKeySpkiB64);
    stored = {
      slot,
      shortId,
      keyPair,
      publicKeySpkiB64,
      fingerprint,
      createdAt: Date.now(),
    };
    await putStoredIdentity(stored);
  }

  return {
    slot: stored.slot,
    shortId: stored.shortId,
    keyPair: stored.keyPair,
    publicKeySpkiB64: stored.publicKeySpkiB64,
    fingerprint: stored.fingerprint,
    isSecondaryTab,
  };
}

export async function regenerateLocalIdentity(slot: string, isSecondaryTab: boolean): Promise<LocalIdentity> {
  const shortId = generateShortId();
  const keyPair = await generateIdentityKeyPair();
  const publicKeySpkiB64 = await exportPublicKeySpkiB64(keyPair.publicKey);
  const fingerprint = await computeFingerprintFromSpkiB64(publicKeySpkiB64);
  const stored: StoredIdentityRecord = {
    slot,
    shortId,
    keyPair,
    publicKeySpkiB64,
    fingerprint,
    createdAt: Date.now(),
  };
  await putStoredIdentity(stored);
  return {
    slot: stored.slot,
    shortId: stored.shortId,
    keyPair: stored.keyPair,
    publicKeySpkiB64: stored.publicKeySpkiB64,
    fingerprint: stored.fingerprint,
    isSecondaryTab,
  };
}

export async function listSessions(): Promise<PeerSession[]> {
  const db = await openDB();
  const tx = db.transaction('sessions', 'readonly');
  const all = (await idbRequest(tx.objectStore('sessions').getAll())) as PeerSession[];
  return all.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

export async function upsertSession(session: PeerSession): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('sessions', 'readwrite');
  await idbRequest(tx.objectStore('sessions').put(session));
}

export async function deleteSessionAndMessages(peerId: string): Promise<void> {
  const db = await openDB();
  const msgs = await listMessagesByPeer(peerId);
  const tx = db.transaction(['sessions', 'messages', 'files'], 'readwrite');
  tx.objectStore('sessions').delete(peerId);
  const msgStore = tx.objectStore('messages');
  const fileStore = tx.objectStore('files');
  for (const m of msgs) {
    msgStore.delete(m.id);
    if (m.file?.blobKey) {
      fileStore.delete(m.file.blobKey);
    }
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listMessagesByPeer(peerId: string): Promise<ChatMessage[]> {
  const db = await openDB();
  const tx = db.transaction('messages', 'readonly');
  const index = tx.objectStore('messages').index('byPeer');
  const rows = (await idbRequest(index.getAll(peerId))) as ChatMessage[];
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function putMessage(message: ChatMessage): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('messages', 'readwrite');
  await idbRequest(tx.objectStore('messages').put(message));
}

export async function saveFileBlob(
  blobKey: string,
  blob: Blob,
  name: string,
  mime: string
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction('files', 'readwrite');
  await idbRequest(
    tx.objectStore('files').put({
      blobKey,
      blob,
      name,
      mime,
      size: blob.size,
      savedAt: Date.now(),
    })
  );
}

export async function getFileBlob(blobKey: string): Promise<{blob: Blob; name: string; mime: string} | undefined> {
  const db = await openDB();
  const tx = db.transaction('files', 'readonly');
  return idbRequest(tx.objectStore('files').get(blobKey));
}

export function loadDevSettings(): DevSettings {
  try {
    const raw = localStorage.getItem(DEV_SETTINGS_KEY);
    if (!raw) return {...DEFAULT_DEV_SETTINGS, stunServers: [...DEFAULT_DEV_SETTINGS.stunServers]};
    const parsed = JSON.parse(raw) as Partial<DevSettings>;
    return {
      unlocked: Boolean(parsed.unlocked),
      viewRole: parsed.viewRole === 'ai' ? 'ai' : 'user',
      stunServers:
        Array.isArray(parsed.stunServers) && parsed.stunServers.length > 0
          ? parsed.stunServers
          : [...DEFAULT_DEV_SETTINGS.stunServers],
      stunAutoRotate: parsed.stunAutoRotate ?? true,
      turnConfig: {
        enabled: Boolean(parsed.turnConfig?.enabled),
        urls: parsed.turnConfig?.urls ?? '',
        username: parsed.turnConfig?.username ?? '',
        credential: parsed.turnConfig?.credential ?? '',
      },
      routeMode: parsed.routeMode === 'direct' || parsed.routeMode === 'relay' ? parsed.routeMode : 'auto',
      firewallWarnEnabled: parsed.firewallWarnEnabled ?? true,
    };
  } catch {
    return {...DEFAULT_DEV_SETTINGS, stunServers: [...DEFAULT_DEV_SETTINGS.stunServers]};
  }
}

export function saveDevSettings(settings: DevSettings): void {
  try {
    localStorage.setItem(DEV_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedEndpoints(): SavedEndpoint[] {
  try {
    const raw = localStorage.getItem(SAVED_ENDPOINTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedEndpoint => Boolean(item && typeof item.apiKey === 'string'))
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));
  } catch {
    return [];
  }
}

export function saveSavedEndpoints(endpoints: SavedEndpoint[]): void {
  try {
    localStorage.setItem(SAVED_ENDPOINTS_KEY, JSON.stringify(endpoints));
  } catch {
    // ignore
  }
}

export function loadLastEndpointKey(): string | null {
  try {
    return localStorage.getItem(LAST_ENDPOINT_KEY) || null;
  } catch {
    return null;
  }
}

export function saveLastEndpointKey(key: string | null): void {
  try {
    if (key) {
      localStorage.setItem(LAST_ENDPOINT_KEY, key);
    } else {
      localStorage.removeItem(LAST_ENDPOINT_KEY);
    }
  } catch {
    // ignore
  }
}
