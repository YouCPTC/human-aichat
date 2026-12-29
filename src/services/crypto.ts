// Lowercase URL-safe unambiguous alphabet for API-key style peer tokens
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * Generates an AI API-key style peer token, e.g. "dl-live-k7m2p9qx4r8n3v5w"
 */
export function generateShortId(length = 18): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < length; i++) {
    body += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  return `dl-live-${body}`;
}

export function normalizeShortId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 64);
}

export function isValidShortId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{5,62}[a-z0-9]$/.test(id);
}

export function maskApiToken(token: string): string {
  if (!token) return '';
  if (token.length <= 12) return token;
  return `${token.slice(0, 8)}••••••••${token.slice(-4)}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generates an ECDSA P-256 identity keypair with extractable = false so the
 * private key can never be read out or stored in plaintext.
 */
export async function generateIdentityKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['sign', 'verify']
  );
}

export async function exportPublicKeySpkiB64(publicKey: CryptoKey): Promise<string> {
  const spki = await crypto.subtle.exportKey('spki', publicKey);
  return arrayBufferToBase64(spki);
}

export async function computeFingerprintFromSpkiB64(spkiB64: string): Promise<string> {
  const spkiBytes = base64ToArrayBuffer(spkiB64);
  const digest = await crypto.subtle.digest('SHA-256', spkiBytes);
  const hex = toHex(digest).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

/**
 * Computes a deterministic MQTT topic name by sorting both peer IDs and hashing with SHA-256.
 */
export async function computeSignalingTopic(idA: string, idB: string): Promise<string> {
  const sorted = [normalizeShortId(idA), normalizeShortId(idB)].sort().join(':');
  const encoded = new TextEncoder().encode(`directlink-topic-v1:${sorted}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hashHex = toHex(digest).slice(0, 32);
  return `directlink/v1/${hashHex}`;
}

/**
 * Computes a device's permanent personal inbox MQTT topic so a Chat client
 * can initiate a P2P connection knowing ONLY the AI endpoint's API key.
 */
export async function computeInboxTopic(targetId: string): Promise<string> {
  const normalized = normalizeShortId(targetId);
  const encoded = new TextEncoder().encode(`directlink-inbox-v1:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hashHex = toHex(digest).slice(0, 32);
  return `directlink/inbox/v1/${hashHex}`;
}

export async function signPayload(privateKey: CryptoKey, payload: string): Promise<string> {
  const data = new TextEncoder().encode(payload);
  const sig = await crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: {name: 'SHA-256'},
    },
    privateKey,
    data
  );
  return arrayBufferToBase64(sig);
}

export async function verifyPayloadSignature(
  spkiB64: string,
  payload: string,
  signatureB64: string
): Promise<boolean> {
  try {
    const publicKey = await crypto.subtle.importKey(
      'spki',
      base64ToArrayBuffer(spkiB64),
      {
        name: 'ECDSA',
        namedCurve: 'P-256',
      },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(payload);
    return await crypto.subtle.verify(
      {
        name: 'ECDSA',
        hash: {name: 'SHA-256'},
      },
      publicKey,
      base64ToArrayBuffer(signatureB64),
      data
    );
  } catch {
    return false;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
