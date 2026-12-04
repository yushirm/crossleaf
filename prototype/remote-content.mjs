import { validateCorpus } from './core.mjs';
import { CONTENT_PATH, MAX_MANIFEST_BYTES, SHA256, decodeJson, sha256Hex, validateRelease } from './release-format.mjs';

export function combinePacks(packs) {
  const combined = { version: 1, works: [], concepts: [], passages: [], relationships: [] };
  for (const pack of packs) {
    for (const field of ['works', 'concepts', 'passages', 'relationships']) {
      for (const record of pack[field].values()) combined[field].push(record);
    }
  }
  return validateCorpus(combined, { publicOnly: true });
}

async function responseBytes(response, maxBytes) {
  const contentType = response.headers.get('Content-Type')?.split(';', 1)[0];
  if (contentType !== 'application/json' || !response.body) throw new Error('Invalid remote JSON response.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > maxBytes) throw new Error('Remote response exceeds its size limit.');
      chunks.push(chunk.value);
    }
  } finally {
    if (size > maxBytes) await reader.cancel();
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function loadRemoteContent(token, { signal, fetcher = fetch } = {}) {
  if (typeof token !== 'string' || !SHA256.test(token)) throw new Error('Enter a valid access key.');
  async function get(path) {
    signal?.throwIfAborted();
    const response = await fetcher(CONTENT_PATH + path, {
      headers: { Authorization: 'Bearer ' + token },
      credentials: 'omit',
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal
    });
    if (response.status === 401) throw new Error('The access key was rejected.');
    if (!response.ok) throw new Error('Remote library is unavailable (HTTP ' + response.status + ').');
    return response;
  }

  const response = await get('/manifest');
  const manifestBytes = await responseBytes(response, MAX_MANIFEST_BYTES);
  const release = await sha256Hex(manifestBytes);
  if (release !== response.headers.get('X-Crossleaf-Release')) throw new Error('Remote manifest checksum mismatch.');
  const manifest = decodeJson(manifestBytes);
  const packs = validateRelease(manifest);
  const validated = [];
  for (const entry of packs) {
    const bytes = await responseBytes(await get('/packs/' + entry.sha256), entry.bytes);
    if (bytes.byteLength !== entry.bytes || await sha256Hex(bytes) !== entry.sha256) {
      throw new Error('Remote pack checksum mismatch.');
    }
    validated.push(validateCorpus(decodeJson(bytes), { publicOnly: true }));
  }
  signal?.throwIfAborted();
  return { corpus: combinePacks(validated), release, collection: manifest.collection };
}
