import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateCorpus } from '../prototype/core.mjs';
import { combinePacks } from '../prototype/remote-content.mjs';
import {
  ACTIVE_KEY, MAX_ARCHIVE_BYTES, MAX_MANIFEST_BYTES, MAX_PACK_BYTES, MAX_PACK_TOTAL,
  MAX_RELEASE_OBJECTS, SHA256, decodeJson, objectKey, releaseKey, sha256Hex, validateRelease
} from '../prototype/release-format.mjs';

export const RELEASE_BUCKET = 'crossleaf-reader-releases-pilot';
export const ARCHIVE_BUCKET = 'crossleaf-source-archive-pilot';
const encode = input => new TextEncoder().encode(JSON.stringify(input));
const artifactBucket = artifact => artifact.kind === 'pack' ? RELEASE_BUCKET : ARCHIVE_BUCKET;

export async function makeRelease(collection, artifacts) {
  const objects = [];
  const payloads = new Map();
  const validated = [];
  for (const { kind, bytes } of artifacts) {
    const entry = { kind, sha256: await sha256Hex(bytes), bytes: bytes.byteLength };
    if (kind === 'pack') validated.push(validateCorpus(decodeJson(bytes), { publicOnly: true }));
    objects.push(entry);
    payloads.set(objectKey(entry), bytes);
  }
  objects.sort((a, b) => objectKey(a).localeCompare(objectKey(b), 'en'));
  const manifest = { version: 1, collection, objects };
  validateRelease(manifest);
  combinePacks(validated);
  const bytes = encode(manifest);
  if (bytes.byteLength > MAX_MANIFEST_BYTES) throw new Error('Release manifest exceeds its size limit.');
  return { manifest, bytes, hash: await sha256Hex(bytes), payloads };
}

export async function syntheticRelease(revision) {
  if (!['synthetic-v1', 'synthetic-v2'].includes(revision)) throw new Error('Unknown synthetic revision.');
  const fixture = decodeJson(await readFile(new URL('../prototype/demo.json', import.meta.url)));
  const source = new TextEncoder().encode('Crossleaf original synthetic infrastructure fixture\n');
  const index = encode({ version: 1, passages: fixture.passages.map(passage => passage.id) });
  fixture.works[0].edition += revision === 'synthetic-v1' ? ' · Remote pilot v1' : ' · Remote pilot v2';
  return makeRelease('synthetic', [
    { kind: 'pack', bytes: encode(fixture) },
    { kind: 'source', bytes: source },
    { kind: 'index', bytes: index }
  ]);
}

export async function approvedRelease(specFile) {
  const root = dirname(await realpath(specFile));
  const approvalFile = await stat(specFile);
  if (!approvalFile.isFile() || approvalFile.size > 1024 * 1024) throw new Error('Invalid private hosting approval file.');
  const spec = decodeJson(await readFile(specFile));
  if (spec?.version !== 1 || !Array.isArray(spec.artifacts) || spec.artifacts.length > MAX_RELEASE_OBJECTS) {
    throw new Error('Invalid private hosting approval file.');
  }
  let packBytes = 0;
  let archiveBytes = 0;
  const artifacts = [];
  for (const entry of spec.artifacts) {
    const { kind, sha256, file, approvals } = entry ?? {};
    const scope = kind === 'pack' ? 'public-redistribution' : 'private-cloud-storage';
    if (!['source', 'index', 'pack'].includes(kind) || typeof file !== 'string' || isAbsolute(file) ||
        typeof sha256 !== 'string' || !SHA256.test(sha256) || !Array.isArray(approvals) || !approvals.length ||
        approvals.some(approval => approval?.decision !== 'host' || approval.scope !== scope ||
          !/^edition-[0-9a-f]{24}$/.test(approval.edition) ||
          typeof approval.evidence !== 'string' || !approval.evidence.trim() ||
          typeof approval.userApproval !== 'string' || !approval.userApproval.trim())) {
      throw new Error('Each artifact requires exact-byte and edition-specific hosting approval.');
    }
    const path = await realpath(resolve(root, file));
    const inside = relative(root, path);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error('Artifact must be inside the approval directory.');
    const info = await stat(path);
    if (kind === 'pack') packBytes += info.size;
    else archiveBytes += info.size;
    if (!info.isFile() || !info.size || (kind === 'pack' && info.size > MAX_PACK_BYTES) ||
        packBytes > MAX_PACK_TOTAL || archiveBytes > MAX_ARCHIVE_BYTES) {
      throw new Error('Approved artifact exceeds the release limits or is not a file.');
    }
    const bytes = await readFile(path);
    if (bytes.byteLength !== info.size || sha256 !== await sha256Hex(bytes)) throw new Error('Approved artifact checksum mismatch.');
    if (kind === 'pack') {
      const pack = validateCorpus(decodeJson(bytes), { publicOnly: true });
      const editions = new Set(approvals.map(approval => approval.edition));
      if (pack.works.size !== editions.size || [...pack.works.keys()].some(id => !editions.has(id))) {
        throw new Error('Pack editions do not match the hosting approvals.');
      }
    }
    artifacts.push({ kind, bytes });
  }
  return makeRelease('approved', artifacts);
}

async function verifyBytes(bytes, hash, expectedSize) {
  if (!bytes || (expectedSize !== undefined && bytes.byteLength !== expectedSize) || await sha256Hex(bytes) !== hash) {
    throw new Error('Missing or checksum-mismatched remote object: ' + hash);
  }
}

async function saveImmutable(store, bucket, key, bytes, hash) {
  const current = await store.get(bucket, key);
  if (current) {
    await verifyBytes(current, hash, bytes.byteLength);
    return false;
  }
  await store.put(bucket, key, bytes);
  await verifyBytes(await store.get(bucket, key), hash, bytes.byteLength);
  return true;
}

export async function stageRelease(store, release) {
  let uploaded = 0;
  for (const entry of release.manifest.objects) {
    const key = objectKey(entry);
    if (await saveImmutable(store, artifactBucket(entry), key, release.payloads.get(key), entry.sha256)) uploaded++;
  }
  const manifestUploaded = await saveImmutable(store, RELEASE_BUCKET, releaseKey(release.hash), release.bytes, release.hash);
  return { release: release.hash, uploaded, reused: release.manifest.objects.length - uploaded, manifestUploaded };
}

export async function activateRelease(store, hash, approval) {
  if (typeof hash !== 'string' || !SHA256.test(hash)) throw new Error('Expected a SHA-256 release ID.');
  const bytes = await store.get(RELEASE_BUCKET, releaseKey(hash));
  if (bytes?.byteLength > MAX_MANIFEST_BYTES) throw new Error('Oversized staged release manifest.');
  await verifyBytes(bytes, hash);
  const manifest = decodeJson(bytes);
  validateRelease(manifest);
  if (manifest.collection === 'approved' && approval?.hash !== hash) {
    throw new Error('Provide the current private approval file for this release.');
  }
  const packs = [];
  for (const entry of manifest.objects) {
    const payload = await store.get(artifactBucket(entry), objectKey(entry));
    await verifyBytes(payload, entry.sha256, entry.bytes);
    if (entry.kind === 'pack') packs.push(validateCorpus(decodeJson(payload), { publicOnly: true }));
  }
  combinePacks(packs);
  const current = await store.get(RELEASE_BUCKET, ACTIVE_KEY);
  if (current && await sha256Hex(current) === hash) return { release: hash, changed: false };
  await store.put(RELEASE_BUCKET, ACTIVE_KEY, bytes);
  await verifyBytes(await store.get(RELEASE_BUCKET, ACTIVE_KEY), hash, bytes.byteLength);
  return { release: hash, changed: true };
}

export function r2Store(account, token) {
  if (!account || !/^[0-9a-f]{32}$/.test(account) || !token) {
    throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in this shell.');
  }
  async function request(method, bucket, key, body) {
    const url = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects/${key}`;
    const headers = { Authorization: 'Bearer ' + token };
    if (method === 'PUT') headers['Content-Type'] = 'application/octet-stream';
    const response = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(120_000) });
    if (method === 'GET' && response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('R2 ' + method + ' failed (HTTP ' + response.status + ').');
    }
    if (method === 'GET') {
      const length = response.headers.get('Content-Length');
      if (length === null || Number(length) > MAX_ARCHIVE_BYTES) {
        await response.body?.cancel();
        throw new Error('R2 object length is missing or exceeds the operator limit.');
      }
      return new Uint8Array(await response.arrayBuffer());
    }
    await response.body?.cancel();
  }
  return {
    get: (bucket, key) => request('GET', bucket, key),
    put: (bucket, key, bytes) => request('PUT', bucket, key, bytes)
  };
}

async function main([command, target, approvalFlag, spec, ...extra]) {
  if (!['plan', 'stage', 'activate'].includes(command) || !target || extra.length ||
      (approvalFlag !== undefined && (approvalFlag !== '--approved-spec' || !spec))) {
    throw new Error('Usage: content_release.mjs plan|stage synthetic-v1|synthetic-v2 | plan|stage approved --approved-spec FILE | activate SHA256 [--approved-spec FILE]');
  }
  const approval = spec ? await approvedRelease(spec) : undefined;
  if (command === 'activate') {
    const store = r2Store(process.env.CLOUDFLARE_ACCOUNT_ID, process.env.CLOUDFLARE_API_TOKEN);
    console.log(JSON.stringify(await activateRelease(store, target, approval)));
    return;
  }
  if ((target === 'approved') !== Boolean(approval)) throw new Error('Select approved and supply its private approval file.');
  const release = approval ?? await syntheticRelease(target);
  if (command === 'plan') {
    console.log(JSON.stringify({ release: release.hash, objects: release.manifest.objects }));
  } else {
    const store = r2Store(process.env.CLOUDFLARE_ACCOUNT_ID, process.env.CLOUDFLARE_API_TOKEN);
    console.log(JSON.stringify(await stageRelease(store, release)));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.code ? 'Release input could not be read (' + error.code + ').' : error.message);
    process.exitCode = 1;
  }
}
