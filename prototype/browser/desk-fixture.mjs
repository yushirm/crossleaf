import { readFile } from 'node:fs/promises';
import { expect, test as base } from '@playwright/test';
import { repeatedText } from './synthetic.mjs';

const assets = new Set(['/', '/style.css', '/demo.json', ...[
  'app', 'core', 'vocabulary', 'atlas', 'comparison', 'journeys', 'inquiry', 'reviews', 'remote-content', 'release-format'
].map(name => `/${name}.mjs`)]);

export const test = base.extend({
  auditPage: [async ({ page, baseURL }, use) => {
    const problems = [];
    page.on('pageerror', error => problems.push(`Page error: ${error.message}`));
    page.on('console', message => {
      if (['error', 'warning'].includes(message.type())) problems.push(`Console: ${message.text()}`);
    });
    page.on('response', response => {
      if (response.status() >= 400) problems.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
    });
    page.on('requestfailed', request => problems.push(`Failed request: ${new URL(request.url()).pathname}`));
    await page.context().route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === baseURL && assets.has(url.pathname) && !url.search &&
          request.method() === 'GET' && request.postData() === null) {
        await route.continue();
      } else {
        problems.push(`Unexpected request: ${request.method()} ${url.origin}${url.pathname}`);
        await route.abort();
      }
    });
    await page.context().routeWebSocket(/./, socket => {
      problems.push('Unexpected WebSocket connection');
      return socket.close();
    });
    await use(page);
    expect(problems).toEqual([]);
  }, { auto: true }]
});
export { expect };

export const explorer = page => page.getByRole('region', { name: 'Concept explorer' });
export const reader = page => page.getByRole('region', { name: 'Reader', exact: true });
export const search = page => page.getByRole('searchbox', { name: 'Search concepts and passages' });
export const editionFilter = page => page.getByLabel('Filter passages by edition');
export const reviewStatus = page => page.locator('#review-status');
export const byButton = (scope, name) => scope.getByRole('button', { name });
export const vocabularyId = name => `vocabulary-${name}`;

export function jsonFile(value, name = 'synthetic.json') {
  return { name, mimeType: 'application/json', buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)) };
}

export async function openDesk(page) {
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('Synthetic demonstration only');
}

export async function openCorpus(page, data) {
  await page.getByLabel('Open local corpus (JSON)').setInputFiles(jsonFile(data));
  await expect(page.locator('#status')).toContainText('Local user-supplied corpus');
  await expect(explorer(page).getByRole('heading', { name: 'Vocabulary atlas' })).toBeVisible();
}

export async function openBlock(page, id) {
  await search(page).fill(`Synthetic block ${id}`);
  await byButton(page.locator('#results'), new RegExp(`Synthetic block ${id}\\b`)).click();
}

export function confirmNext(page, message, accept) {
  return page.waitForEvent('dialog').then(async dialog => {
    const text = dialog.message();
    await (accept ? dialog.accept() : dialog.dismiss());
    expect(text).toContain(message);
  });
}

export async function openEditor(page) {
  const scope = reader(page);
  const form = scope.locator('form');
  if (!await form.isVisible()) await scope.getByText('Review an association or relationship', { exact: true }).click();
  return {
    concept: form.getByLabel('Concept (relationship starts here)'),
    target: form.getByLabel('Target concept (optional)'),
    label: form.getByLabel('Directional relationship label', { exact: false }),
    source: form.getByLabel('Select the supporting text below', { exact: false }),
    note: form.getByLabel('Explain why the exact span', { exact: false }),
    attestation: form.getByRole('checkbox'),
    submit: form.getByRole('button', { name: /(?:Save|Update) local/ }),
    message: form.getByRole('status')
  };
}

export async function selectText(source, quote = 'abhyāsa', last = true) {
  const display = repeatedText.replaceAll('\r\n', '\n');
  const start = last ? display.lastIndexOf(quote) : display.indexOf(quote);
  expect(start).toBeGreaterThanOrEqual(0);
  await source.evaluate((element, [start, end]) => {
    element.focus();
    element.setSelectionRange(start, end);
  }, [start, start + quote.length]);
}

export async function exportNotebook(page) {
  const downloadPromise = page.waitForEvent('download');
  await byButton(page, 'Export private review notebook').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('crossleaf-private-reviews.json');
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}

export async function importNotebook(page, data, name = 'notebook.json') {
  await page.getByLabel('Open private review notebook', { exact: false }).setInputFiles(jsonFile(data, name));
}

// Pause one real browser operation until the test has made its competing UI change.
export async function gateOperation(page, operation, filename) {
  await page.evaluate(({ operation, filename }) => {
    const owner = operation === 'digest' ? SubtleCrypto.prototype : Blob.prototype;
    const original = owner[operation];
    let waiting = true;
    owner[operation] = async function (...args) {
      if (waiting && (!filename || this.name === filename)) {
        waiting = false;
        await new Promise(resolve => { window.releaseQaOperation = resolve; });
        owner[operation] = original;
        const result = await original.apply(this, args);
        window.finishedQaOperation = true;
        return result;
      }
      return original.apply(this, args);
    };
  }, { operation, filename });
  return {
    started: () => page.waitForFunction(() => Boolean(window.releaseQaOperation) && !window.finishedQaOperation),
    release: () => page.evaluate(async () => {
      window.releaseQaOperation();
      // Let the resumed operation and its UI continuation finish before asserting state.
      while (!window.finishedQaOperation) await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      delete window.releaseQaOperation;
      delete window.finishedQaOperation;
    })
  };
}
