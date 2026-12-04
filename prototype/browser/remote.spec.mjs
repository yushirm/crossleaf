import { test, expect, openCorpus, openDesk } from './desk-fixture.mjs';
import { studyData } from './synthetic.mjs';
import { syntheticRelease } from '../../scripts/content_release.mjs';
import { objectKey } from '../release-format.mjs';

test('remote pilot verifies packs, preserves the reader on corruption, and allows local replacement', async ({ page, baseURL }) => {
  const release = await syntheticRelease('synthetic-v1');
  const entry = release.manifest.objects.find(object => object.kind === 'pack');
  const key = 'a'.repeat(64);
  let requests = 0;
  let corrupt = false;
  await page.route(baseURL + '/api/content/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    expect(request.method()).toBe('GET');
    expect(request.headers().authorization).toBe('Bearer ' + key);
    requests++;
    if (path === '/api/content/manifest') {
      await route.fulfill({
        body: Buffer.from(release.bytes),
        contentType: 'application/json',
        headers: { 'X-Crossleaf-Release': release.hash }
      });
    } else {
      expect(path).toBe('/api/content/packs/' + entry.sha256);
      const bytes = corrupt ? new Uint8Array(entry.bytes) : release.payloads.get(objectKey(entry));
      await route.fulfill({ body: Buffer.from(bytes), contentType: 'application/json' });
    }
  });

  await openDesk(page);
  expect(requests).toBe(0);
  await page.getByText('Open remote pilot library', { exact: true }).click();
  const input = page.getByLabel('Pilot access key');
  const load = page.getByRole('button', { name: 'Load remote library' });
  await input.fill(key);
  await load.click();
  await expect(page.locator('#status')).toContainText('Synthetic remote pilot');
  await expect(input).toBeEmpty();
  expect(requests).toBe(2);
  corrupt = true;
  await input.fill(key);
  await load.click();
  await expect(page.getByRole('alert')).toContainText('Remote pack checksum mismatch');
  await expect(page.locator('#status')).toContainText(release.hash.slice(0, 12));
  await openCorpus(page, studyData);
  await expect(page.getByRole('alert')).toBeHidden();
  expect(requests).toBe(4);
});
