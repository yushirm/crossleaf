import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import worker from '../cloudflare/worker.mjs';
import { loadRemoteContent } from '../prototype/remote-content.mjs';
import { ACTIVE_KEY, CONTENT_PATH, objectKey, releaseKey, sha256Hex } from '../prototype/release-format.mjs';
import { activateRelease, approvedRelease, ARCHIVE_BUCKET, RELEASE_BUCKET, stageRelease, syntheticRelease } from '../scripts/content_release.mjs';

const token = 'a'.repeat(64);
const [first, second] = await Promise.all(['synthetic-v1', 'synthetic-v2'].map(syntheticRelease));
const packHash = release => release.manifest.objects.find(object => object.kind === 'pack').sha256;

function memoryStore() {
  const contents = new Map();
  return {
    async get(bucket, key) { return contents.get(bucket + '/' + key)?.slice() ?? null; },
    async put(bucket, key, bytes) { contents.set(bucket + '/' + key, bytes.slice()); }
  };
}

function serve(store, env = {}) {
  let storageReads = 0;
  async function read(key) {
    storageReads++;
    return store.get(RELEASE_BUCKET, key);
  }
  const fetcher = (path, init) => worker.fetch(new Request('https://example.test' + path, init), {
    ASSETS: { fetch: () => new Response('static') },
    RELEASES: {
      async get(key) {
        const bytes = await read(key);
        return bytes && { size: bytes.byteLength, body: bytes, arrayBuffer: async () => bytes.buffer };
      },
      async head(key) {
        const bytes = await read(key);
        return bytes && { size: bytes.byteLength };
      }
    },
    CROSSLEAF_CONTENT_TOKEN: token,
    ...env
  });
  return { fetcher, reads: () => storageReads };
}

test('release staging is deterministic, verifies stored bytes and reuses immutable objects', async () => {
  const store = memoryStore();
  assert.equal(first.hash, (await syntheticRelease('synthetic-v1')).hash);
  assert.equal((await stageRelease(store, first)).uploaded, 3);
  assert.equal(await store.get(RELEASE_BUCKET, ACTIVE_KEY), null);
  assert.deepEqual(await stageRelease(store, first), {
    release: first.hash, uploaded: 0, reused: 3, manifestUploaded: false
  });
  await activateRelease(store, first.hash);
  const source = first.manifest.objects.find(object => object.kind === 'source');
  await store.put(ARCHIVE_BUCKET, objectKey(source), new Uint8Array(source.bytes));
  await assert.rejects(stageRelease(store, second), /checksum-mismatched/);
  assert.equal(await store.get(RELEASE_BUCKET, releaseKey(second.hash)), null);
  assert.equal(await sha256Hex(await store.get(RELEASE_BUCKET, ACTIVE_KEY)), first.hash);
});

test('activation verifies every object before switching and rollback selects the previous complete release', async () => {
  const store = memoryStore();
  await stageRelease(store, first);
  await activateRelease(store, first.hash);
  await store.put(RELEASE_BUCKET, releaseKey(second.hash), second.bytes);
  await assert.rejects(activateRelease(store, second.hash), /checksum-mismatched/);
  assert.equal(await sha256Hex(await store.get(RELEASE_BUCKET, ACTIVE_KEY)), first.hash);
  assert.equal((await stageRelease(store, second)).uploaded, 1);
  assert.equal((await activateRelease(store, second.hash)).changed, true);
  assert.equal((await activateRelease(store, second.hash)).changed, false);
  await activateRelease(store, first.hash);
  assert.equal(await sha256Hex(await store.get(RELEASE_BUCKET, ACTIVE_KEY)), first.hash);
});

test('publisher artifacts require matching edition, scope and byte approvals before activation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'crossleaf-approval-'));
  t.after(() => rm(directory, { recursive: true }));
  const edition = 'edition-' + 'a'.repeat(24);
  const pack = JSON.parse(await readFile(new URL('../prototype/demo.json', import.meta.url), 'utf8'));
  pack.works[0].id = edition;
  for (const passage of pack.passages) passage.workId = edition;
  const bytes = new TextEncoder().encode(JSON.stringify(pack));
  await writeFile(join(directory, 'pack.json'), bytes);
  const approval = { edition, decision: 'host', scope: 'public-redistribution', evidence: 'Synthetic test evidence', userApproval: 'Synthetic test approval' };
  const spec = join(directory, 'approval.json');
  const artifact = { kind: 'pack', file: 'pack.json', sha256: await sha256Hex(bytes), approvals: [approval] };
  const writeSpec = () => writeFile(spec, JSON.stringify({ version: 1, artifacts: [artifact] }));
  await writeSpec();
  const release = await approvedRelease(spec);
  const store = memoryStore();
  await stageRelease(store, release);
  await assert.rejects(activateRelease(store, release.hash), /current private approval/);
  await activateRelease(store, release.hash, release);
  approval.scope = 'private-cloud-storage';
  await writeSpec();
  await assert.rejects(approvedRelease(spec), /edition-specific hosting approval/);
  approval.scope = 'public-redistribution';
  approval.edition = 'edition-' + 'b'.repeat(24);
  await writeSpec();
  await assert.rejects(approvedRelease(spec), /Pack editions do not match/);
  approval.edition = edition;
  await writeSpec();
  await writeFile(join(directory, 'pack.json'), '{}');
  await assert.rejects(approvedRelease(spec), /checksum mismatch/);
});

test('Worker authorizes before R2 reads and serves only current packs with private no-store', async () => {
  const store = memoryStore();
  const { fetcher, reads } = serve(store);
  const auth = { headers: { Authorization: 'Bearer ' + token } };
  const manifestPath = CONTENT_PATH + '/manifest';
  const path = hash => CONTENT_PATH + '/packs/' + hash;
  assert.equal((await fetcher('/')).status, 200);
  assert.equal((await fetcher(manifestPath)).status, 401);
  assert.equal((await fetcher(manifestPath, { headers: { Authorization: 'Bearer ' + 'b'.repeat(64) } })).status, 401);
  assert.equal((await fetcher(manifestPath, { method: 'POST', ...auth })).status, 405);
  assert.equal((await fetcher(CONTENT_PATH + '/source/active.json', auth)).status, 404);
  assert.equal(reads(), 0);
  assert.equal((await fetcher(manifestPath, auth)).status, 503);
  assert.equal((await serve(store, { CROSSLEAF_CONTENT_TOKEN: 'unset' }).fetcher(manifestPath, auth)).status, 503);
  await stageRelease(store, first);
  await stageRelease(store, second);
  await activateRelease(store, first.hash);
  const manifest = await fetcher(manifestPath, auth);
  assert.equal(manifest.headers.get('X-Crossleaf-Release'), first.hash);
  assert.equal(manifest.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(manifest.headers.get('Access-Control-Allow-Origin'), null);
  const pack = await fetcher(path(packHash(first)), auth);
  assert.equal(await sha256Hex(await pack.arrayBuffer()), packHash(first));
  assert.equal(pack.headers.get('Cache-Control'), 'private, no-store');
  const head = await fetcher(path(packHash(first)), { method: 'HEAD', ...auth });
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await fetcher(path(packHash(first)))).status, 401);
  assert.equal((await fetcher(path(packHash(second)), auth)).status, 404);
  assert.equal((await fetcher(path(first.manifest.objects.find(object => object.kind === 'source').sha256), auth)).status, 404);
});

test('browser validates release and pack bytes and rejects corrupted data without forwarding the token', async () => {
  const store = memoryStore();
  await stageRelease(store, first);
  await activateRelease(store, first.hash);
  const { fetcher } = serve(store);
  const result = await loadRemoteContent(token, { fetcher(path, options) {
    assert.ok(path.startsWith(CONTENT_PATH + '/'));
    assert.equal(options.redirect, 'error');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.credentials, 'omit');
    return fetcher(path, options);
  } });
  assert.equal(result.release, first.hash);
  assert.equal(result.corpus.works.size, 1);
  await assert.rejects(loadRemoteContent(token, { fetcher: async (...args) => {
    const response = await fetcher(...args);
    response.headers.set('X-Crossleaf-Release', second.hash);
    return response;
  } }), /manifest checksum mismatch/);
  const entry = first.manifest.objects.find(object => object.kind === 'pack');
  await store.put(RELEASE_BUCKET, objectKey(entry), new Uint8Array(entry.bytes));
  await assert.rejects(loadRemoteContent(token, { fetcher }), /pack checksum mismatch/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(loadRemoteContent(token, { signal: controller.signal, fetcher: () => assert.fail() }), { name: 'AbortError' });
});
