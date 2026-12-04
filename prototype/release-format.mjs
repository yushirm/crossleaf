export const CONTENT_PATH = '/api/content';
export const ACTIVE_KEY = 'active.json';
export const MAX_PACK_BYTES = 10 * 1024 * 1024;
export const MAX_PACK_TOTAL = 128 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 16 * 1024;
export const MAX_RELEASE_OBJECTS = 64;
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const SHA256 = /^[0-9a-f]{64}$/;

export const releaseKey = hash => 'releases/' + hash + '.json';
export const objectKey = ({ kind, sha256 }) => kind + '/' + sha256;

export function decodeJson(bytes) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function validateRelease(input) {
  if (input?.version !== 1 || !['synthetic', 'approved'].includes(input.collection) ||
      !Array.isArray(input.objects) || input.objects.length > MAX_RELEASE_OBJECTS) {
    throw new Error('Unsupported remote release manifest.');
  }
  const keys = new Set();
  const packs = [];
  let packBytes = 0;
  let archiveBytes = 0;
  for (const entry of input.objects) {
    if (!entry || !['pack', 'source', 'index'].includes(entry.kind) ||
        typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256) ||
        !Number.isSafeInteger(entry.bytes) || entry.bytes < 1 || keys.has(objectKey(entry))) {
      throw new Error('Invalid or duplicate remote release object.');
    }
    keys.add(objectKey(entry));
    if (entry.kind === 'pack') {
      if (entry.bytes > MAX_PACK_BYTES) throw new Error('Remote pack exceeds 10 MiB.');
      packs.push(entry);
      packBytes += entry.bytes;
    } else {
      archiveBytes += entry.bytes;
    }
  }
  if (!packs.length || packBytes > MAX_PACK_TOTAL || archiveBytes > MAX_ARCHIVE_BYTES) {
    throw new Error('Remote release exceeds the supported storage limits or has no reader packs.');
  }
  return packs;
}
