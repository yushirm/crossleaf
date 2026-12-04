import assert from 'node:assert/strict';
import { loadRemoteContent } from '../prototype/remote-content.mjs';
import { CONTENT_PATH, SHA256, sha256Hex } from '../prototype/release-format.mjs';
import { syntheticRelease } from './content_release.mjs';

const [revision] = process.argv.slice(2);
const base = new URL(process.env.CROSSLEAF_PILOT_URL ?? '');
const token = process.env.CROSSLEAF_CONTENT_TOKEN;
if (base.protocol !== 'https:' || !/^crossleaf-content-pilot\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname) ||
    base.username || base.password || base.port || typeof token !== 'string' || !SHA256.test(token)) {
  throw new Error('Set the dedicated HTTPS pilot URL and its access key.');
}

const auth = { Authorization: 'Bearer ' + token };
const get = (path, options) => fetch(new URL(path, base), { ...options, redirect: 'error' });
const manifestPath = CONTENT_PATH + '/manifest';
const packPath = hash => CONTENT_PATH + '/packs/' + hash;

const shell = await get('/');
assert.equal(shell.status, 200);
assert.match(await shell.text(), /Open remote pilot library/);
const asset = await get('/style.css');
assert.equal(asset.status, 200);
assert.match(asset.headers.get('Content-Type'), /text\/css/);
const etag = asset.headers.get('ETag');
assert.ok(etag);
assert.equal((await get('/style.css', { headers: { 'If-None-Match': etag } })).status, 304);
for (const path of ['/core.test.mjs', '/browser/study.spec.mjs', '/node_modules/playwright/package.json', '/.dev.vars.pilot']) {
  assert.equal((await get(path)).status, 404);
}

const missingKey = await get(manifestPath);
assert.equal(missingKey.status, 401);
assert.equal(missingKey.headers.get('Cache-Control'), 'private, no-store');
assert.equal((await get(manifestPath + '?token=' + '0'.repeat(64))).status, 401);
const wrongKey = token === '0'.repeat(64) ? '1'.repeat(64) : '0'.repeat(64);
assert.equal((await get(manifestPath, { headers: { Authorization: 'Bearer ' + wrongKey } })).status, 401);
assert.equal((await get(manifestPath, { method: 'POST', headers: auth })).status, 405);
assert.equal((await get(CONTENT_PATH + '/source/active.json', { headers: auth })).status, 404);

if (revision === 'inactive') {
  assert.equal((await get(manifestPath, { headers: auth })).status, 503);
} else {
  const expected = await syntheticRelease(revision);
  const manifest = await get(manifestPath, { headers: { ...auth, Origin: 'https://example.invalid' } });
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(manifest.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(manifest.headers.get('X-Crossleaf-Release'), expected.hash);
  assert.equal(await sha256Hex(await manifest.arrayBuffer()), expected.hash);
  const pack = expected.manifest.objects.find(object => object.kind === 'pack');
  const loaded = await loadRemoteContent(token, { fetcher: get });
  assert.equal(loaded.release, expected.hash);
  assert.equal(loaded.corpus.works.size, 1);
  assert.equal((await get(packPath(pack.sha256))).status, 401);
  const packHead = await get(packPath(pack.sha256), { method: 'HEAD', headers: auth });
  assert.equal(packHead.status, 200);
  assert.equal(packHead.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(Number(packHead.headers.get('X-Crossleaf-Pack-Bytes')), pack.bytes);
  assert.equal((await packHead.arrayBuffer()).byteLength, 0);
  const other = await syntheticRelease(revision === 'synthetic-v1' ? 'synthetic-v2' : 'synthetic-v1');
  const otherPack = other.manifest.objects.find(object => object.kind === 'pack');
  assert.equal((await get(packPath(otherPack.sha256), { headers: auth })).status, 404);
  for (const object of expected.manifest.objects.filter(object => object.kind !== 'pack')) {
    assert.equal((await get(packPath(object.sha256), { headers: auth })).status, 404);
  }
}
console.log(`Remote pilot checks passed for ${revision}.`);
