import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { EncryptionError } from '../utils/errors.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

function getKey(): Buffer {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || key.length !== 64) {
    throw new EncryptionError('ENCRYPTION_KEY must be a 64-character hex string');
  }
  return Buffer.from(key, 'hex');
}

export interface EncryptedData {
  ciphertext: string; // hex
  iv: string; // hex
  tag: string; // hex
}

export function encrypt(plaintext: string): EncryptedData {
  const key = getKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();

  return {
    ciphertext: encrypted,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
  };
}

export function decrypt(data: EncryptedData): string {
  const key = getKey();
  const iv = Buffer.from(data.iv, 'hex');
  const tag = Buffer.from(data.tag, 'hex');
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  decipher.setAuthTag(tag);

  let decrypted = decipher.update(data.ciphertext, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

/** Encrypt a Canvas API key for database storage. */
export function encryptApiKey(apiKey: string): {
  canvasApiKey: string;
  canvasApiKeyIv: string;
  canvasApiKeyTag: string;
} {
  const { ciphertext, iv, tag } = encrypt(apiKey);
  return {
    canvasApiKey: ciphertext,
    canvasApiKeyIv: iv,
    canvasApiKeyTag: tag,
  };
}

/** Decrypt a Canvas API key from database fields. */
export function decryptApiKey(fields: {
  canvasApiKey: string | null;
  canvasApiKeyIv: string | null;
  canvasApiKeyTag: string | null;
}): string | null {
  if (!fields.canvasApiKey || !fields.canvasApiKeyIv || !fields.canvasApiKeyTag) {
    return null;
  }
  return decrypt({
    ciphertext: fields.canvasApiKey,
    iv: fields.canvasApiKeyIv,
    tag: fields.canvasApiKeyTag,
  });
}
