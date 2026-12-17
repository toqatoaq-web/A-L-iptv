import type {
  AccountRecord,
  AppSettings,
  FavoriteItem,
  RadioStation,
} from '../types/iptv';

export interface EncryptedBackupEnvelope {
  format: 'novastream-encrypted-backup-v1';
  createdAt: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: number;
  accounts: AccountRecord[];
  radioStations: RadioStation[];
  favorites: FavoriteItem[];
  settings: AppSettings;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupPayload(
  payload: BackupPayload,
  passphrase: string
): Promise<EncryptedBackupEnvelope> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('يجب أن تكون كلمة مرور النسخة الاحتياطية 4 أحرف على الأقل');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);

  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );

  return {
    format: 'novastream-encrypted-backup-v1',
    createdAt: Date.now(),
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encryptedBuf)),
  };
}

export async function decryptBackupEnvelope(
  rawJson: string,
  passphrase: string
): Promise<BackupPayload> {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(rawJson) as EncryptedBackupEnvelope;
  } catch {
    throw new Error('ملف النسخة الاحتياطية غير صالح (ليس بصيغة JSON)');
  }

  if (
    envelope?.format !== 'novastream-encrypted-backup-v1' ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext
  ) {
    throw new Error('صيغة ملف النسخة الاحتياطية غير مدعومة');
  }

  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const key = await deriveAesKey(passphrase, salt);

  try {
    const decryptedBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
    const jsonText = new TextDecoder().decode(decryptedBuf);
    const parsed = JSON.parse(jsonText) as BackupPayload;
    if (!parsed || !Array.isArray(parsed.accounts)) {
      throw new Error('محتوى النسخة الاحتياطية تالف');
    }
    return parsed;
  } catch {
    throw new Error('كلمة مرور فك التشفير غير صحيحة أو الملف تالف');
  }
}

export async function hashPinCode(
  pin: string,
  existingSalt?: string
): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt
    ? fromBase64(existingSalt)
    : crypto.getRandomValues(new Uint8Array(12));
  const salt = existingSalt || toBase64(saltBytes);
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return {
    hash: toBase64(new Uint8Array(digest)),
    salt,
  };
}

export async function verifyPinCode(
  pin: string,
  expectedHash?: string,
  salt?: string
): Promise<boolean> {
  if (!expectedHash || !salt) return false;
  const computed = await hashPinCode(pin, salt);
  return computed.hash === expectedHash;
}

export function maskSecretString(value?: string): string {
  if (!value) return '••••••••';
  if (value.length <= 6) return '••••••';
  return `${value.slice(0, 4)}••••••••${value.slice(-2)}`;
}
