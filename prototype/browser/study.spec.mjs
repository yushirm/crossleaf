import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  test, expect, openDesk, openCorpus, openBlock, openEditor, confirmNext, gateOperation,
  byButton, search, explorer, reader, editionFilter, jsonFile
} from './desk-fixture.mjs';
import { studyData, first, second, originalURL, originalHash, writeCompiledLibrary } from './synthetic.mjs';

test('folder verifies two editions, and a bad second pack retains the old reader and filters', async ({ page }, info) => {
  await openDesk(page);
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = function (...args) {
      if (this.name === 'unreferenced.json') throw new Error('Unreferenced original was read');
      return read.apply(this, args);
    };
  });
  // Content-addressed pack names are long. Keep directory-picker fixtures below
  // the Windows path length limit even when the test title is long.
  const outputRoot = dirname(info.outputDir);
  await mkdir(outputRoot, { recursive: true });
  const fixtures = await mkdtemp(join(outputRoot, 'packs-'));
  const folder = page.getByLabel('Open compiled library folder', { exact: false });
  await folder.setInputFiles(await writeCompiledLibrary(join(fixtures, 'valid')));
  await expect(page.locator('#status, #error').filter({ hasText: /2 editions|Library import failed/ })).toContainText('2 editions · 7 passages');
  await editionFilter(page).selectOption(first.id);
  await openBlock(page, 'A1');
  await expect(reader(page)).toContainText(originalURL);
  await expect(reader(page)).toContainText(originalHash);
  await folder.setInputFiles(await writeCompiledLibrary(join(fixtures, 'corrupt'), { corruptLastPack: true }));
  await expect(page.getByRole('alert')).toContainText('Compiled pack hash mismatch');
  await expect(page.locator('#progress')).toBeEmpty();
  await expect(page.locator('#status')).toContainText('2 editions · 7 passages');
  await expect(editionFilter(page)).toHaveValue(first.id);
  await expect(reader(page)).toContainText('Synthetic block A1');

  const pending = await gateOperation(page, 'arrayBuffer', 'sivananda-compile.json');
  await folder.setInputFiles(await writeCompiledLibrary(join(fixtures, 'superseded')));
  await pending.started();
  await openCorpus(page, studyData);
  await pending.release();
  await expect(page.locator('#status')).toContainText('Local user-supplied corpus');
  await expect(page.locator('#progress')).toBeEmpty();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('JSON import rejects malformed and broken evidence and ignores a superseded file', async ({ page }) => {
  await openDesk(page);
  const picker = page.getByLabel('Open local corpus (JSON)');
  await picker.setInputFiles(jsonFile('{ broken'));
  await expect(page.getByRole('alert')).toContainText('Import failed; previous corpus unchanged');
  await expect(page.locator('#status')).toContainText('Synthetic demonstration only');
  const demo = JSON.parse(await readFile(new URL('../demo.json', import.meta.url), 'utf8'));
  demo.relationships[0].evidence.quote = 'Incorrect synthetic quote';
  await picker.setInputFiles(jsonFile(demo));
  await expect(page.getByRole('alert')).toContainText('Evidence does not match source');
  const pending = await gateOperation(page, 'text', 'obsolete.json');
  await picker.setInputFiles(jsonFile('{ obsolete', 'obsolete.json'));
  await pending.started();
  await openCorpus(page, studyData);
  await pending.release();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(search(page)).toHaveValue('');
  await expect(editionFilter(page).getByRole('option')).toHaveCount(3);
  await openCorpus(page, studyData);
  await expect(editionFilter(page).getByRole('option')).toHaveCount(3);
  await expect(page.locator('#results')).toContainText('5 text search matches');
});

test('a late demo load retains a failed user import message', async ({ page, baseURL }) => {
  const requested = Promise.withResolvers();
  const resume = Promise.withResolvers();
  await page.route(`${baseURL}/demo.json`, async route => {
    requested.resolve();
    await resume.promise;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  try {
    await requested.promise;
    await page.getByLabel('Open local corpus (JSON)').setInputFiles(jsonFile('{ broken'));
    await expect(page.getByRole('alert')).toContainText('Import failed; previous corpus unchanged');
  } finally {
    resume.resolve();
  }
  await expect(page.locator('#status')).toContainText('Synthetic demonstration only');
  await expect(page.getByRole('alert')).toContainText('Import failed; previous corpus unchanged');
  await openCorpus(page, studyData);
  await expect(page.getByRole('alert')).toBeHidden();
});

test('atlas counts passages by edition, while structural filters preserve adjacent source navigation', async ({ page }) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  const graph = explorer(page);
  await expect(graph.locator('.atlas-node')).toHaveCount(14);
  await expect(graph.locator('svg path')).toHaveCount(0);
  await expect(graph).toContainText('No local relationships yet');
  await search(page).fill('abhyasa');
  await expect(page.locator('#results')).toContainText('2 text search matches');
  await byButton(graph, /^Abhyāsa/).focus();
  await page.keyboard.press('Enter');
  await expect(graph.getByRole('heading', { name: 'Concept explorer' })).toBeFocused();
  await expect(graph).toContainText('2 matching passages across 2 editions');
  await graph.getByText('Compare editions', { exact: true }).click();
  const amber = byButton(graph, /^Synthetic amber.*1 literal matches/);
  const indigo = byButton(graph, /^Synthetic indigo.*1 literal matches/);
  await expect(amber).toBeVisible();
  await expect(indigo).toBeVisible();
  await openBlock(page, 'A1');
  await expect(reader(page).getByRole('heading', { name: 'Reader' })).toBeFocused();
  await expect(reader(page)).toContainText('Synthetic fixture author · Test edition 1');
  await expect(reader(page)).toContainText('Synthetic study notes · Original Crossleaf QA fixture');
  await expect(reader(page)).toContainText('Local-only status exercises the private import path');
  await expect(byButton(reader(page), 'Previous passage')).toBeDisabled();
  await byButton(reader(page), 'Next passage').press('Enter');
  await expect(reader(page)).toContainText('Contents entry');
  await byButton(reader(page), 'Next passage').click();
  await expect(reader(page)).toContainText('Synthetic block A3');
  await expect(reader(page)).toContainText('Contents entry');
  await expect(reader(page).getByText('Review an association or relationship')).toHaveCount(0);
  await indigo.press('Enter');
  await expect(indigo).toBeFocused();
  await expect(editionFilter(page)).toHaveValue(second.id);
  await expect(reader(page)).toContainText('outside the active edition filter');
  await byButton(graph, 'Explore all editions').click();
  await page.getByLabel('Include publication matter and contents').check();
  await search(page).fill('abhyasa');
  await expect(page.locator('#results')).toContainText('4 text search matches');
  await expect(graph).toContainText('4 matching passages across 2 editions');
});

test('comparison pins survive filter and failed replacement, retain attribution and stack on narrow screens', async ({ page }, info) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  await openBlock(page, 'A1');
  await byButton(reader(page), 'Pin / replace A').click();
  await byButton(reader(page), 'Pin / replace B').click();
  await expect(reader(page)).toContainText('already in the other comparison slot');
  await openBlock(page, 'B1');
  await byButton(reader(page), 'Pin / replace B').click();
  await editionFilter(page).selectOption(first.id);
  await page.getByLabel('Open local corpus (JSON)').setInputFiles(jsonFile({ version: 99 }));
  await expect(page.getByRole('alert')).toContainText('Unsupported corpus version');
  await byButton(reader(page), 'View comparison').click();
  const panel = page.getByRole('region', { name: /Compare passages/ });
  await expect(panel.getByRole('heading', { name: 'Parallel reading' })).toBeFocused();
  const [left, right] = await panel.getByRole('article').all();
  await expect(left).toContainText(originalURL);
  await expect(left).toContainText('Synthetic block A1');
  await expect(right).toContainText('Synthetic block B1');
  expect((await right.boundingBox()).x).toBeGreaterThan((await left.boundingBox()).x);
  await panel.screenshot({ path: info.outputPath('synthetic-parallel-reading.png') });
  await page.setViewportSize({ width: 320, height: 800 });
  const boxes = await Promise.all([left.boundingBox(), right.boundingBox()]);
  expect(boxes[0].x).toBeCloseTo(boxes[1].x);
  expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].y + boxes[0].height);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await byButton(panel, 'Open passage B in reader').click();
  await expect(reader(page)).toContainText('outside the active edition filter');
  await byButton(panel, 'Unpin B').click();
  await expect(panel.getByText('Compare passages · 1 of 2 passages pinned')).toBeFocused();
  await openCorpus(page, studyData);
  await expect(panel).toBeHidden();
});

test('journey restores its step and marks, preserves a draft across scope changes, then resets on replacement', async ({ page }) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  const graph = explorer(page);
  await byButton(graph, 'Reading journeys').press('Enter');
  await expect(graph.getByRole('heading', { name: 'Concept explorer' })).toBeFocused();
  await byButton(graph, /^Practice and discernment/).press('Enter');
  await expect(graph.getByRole('heading', { name: 'Abhyāsa' })).toBeFocused();
  await expect(byButton(graph, 'Previous step')).toBeDisabled();
  await byButton(graph, 'Mark step read').click();
  await expect(byButton(graph, 'Undo read mark')).toBeFocused();
  await expect(byButton(graph, 'Undo read mark')).toHaveAttribute('aria-pressed', 'true');
  await byButton(graph, 'Next step').click();
  await expect(graph.getByRole('heading', { name: 'Vairāgya' })).toBeFocused();
  await byButton(graph, /Synthetic block A1/).click();
  const form = await openEditor(page);
  await expect(form.concept).toHaveValue('vocabulary-vairagya');
  await form.note.fill('A synthetic draft that should survive scope changes.');
  await editionFilter(page).selectOption(second.id);
  await expect(graph).toContainText('No candidate or reviewed records in this edition scope');
  await byButton(graph, 'Search this question across all editions').click();
  await expect(form.note).toHaveValue(/should survive/);
  await byButton(graph, 'Open vocabulary atlas').click();
  await byButton(graph, 'Reading journeys').click();
  await byButton(graph, /^Practice and discernment.*1\/4/).click();
  await expect(graph).toContainText('Step 2 of 4 · 1 personally marked read');
  await byButton(graph, 'Previous step').click();
  await byButton(graph, 'Undo read mark').click();
  await expect(byButton(graph, 'Mark step read')).toHaveAttribute('aria-pressed', 'false');
  await byButton(graph, 'Mark step read').click();
  const discard = confirmNext(page, 'Discard the current review notebook or unsaved draft', true);
  await openCorpus(page, studyData);
  await discard;
  await byButton(graph, 'Reading journeys').click();
  await expect(byButton(graph, /^Practice and discernment.*0\/4/)).toBeVisible();
});

test('inquiry separates exact spans and abstains from metadata, substring, negation and structural near misses', async ({ page }, info) => {
  await openDesk(page);
  await page.context().setOffline(true);
  await openCorpus(page, studyData);
  const graph = explorer(page);
  await byButton(graph, 'Inquiry desk').press('Enter');
  const question = graph.getByRole('textbox', { name: 'What would you like to investigate?' });
  const results = graph.getByRole('region', { name: 'Inquiry results' });
  await expect(question).toBeFocused();
  const ask = async value => {
    await question.fill(value);
    await byButton(graph, 'Find source material').press('Enter');
    await expect(results.getByRole('heading', { name: 'Source candidates' })).toBeFocused();
  };
  await ask('What about sustained practice and dispassion?');
  await expect(results).toContainText('No answer generated');
  await expect(results).toContainText('Vocabulary expansion matches · 2');
  await expect(results).toContainText('Private reviews involving recognised concepts · 0');
  await expect(byButton(results, /Synthetic block A1/)).toHaveAccessibleName(/A1 Unreviewed terminology/);
  await results.screenshot({ path: info.outputPath('synthetic-inquiry.png') });
  await byButton(results, 'Inspect Vairāgya match').click();
  await expect(reader(page).locator('blockquote mark')).toHaveText('vairāgya');
  await ask('Dharma');
  await byButton(results.locator('.inquiry-evidence').first(), /Synthetic block B2/).click();
  await expect(reader(page).locator('blockquote mark')).toHaveText('Dharma');
  await ask('What about sustained practice and dispassion?');
  await byButton(results, 'Inspect Vairāgya match').click();
  await editionFilter(page).selectOption(second.id);
  await expect(results).toContainText('Vocabulary expansion matches · 1');
  await expect(byButton(results, 'Inspect Vairāgya match')).toHaveCount(0);
  await expect(reader(page)).toContainText('outside the active edition filter');
  await byButton(results, 'Search all editions').click();
  await expect(results).toContainText('Vocabulary expansion matches · 2');
  await question.fill('metadataonly');
  await expect(graph).toContainText('Displayed results are for the last submitted question');
  await expect(results).toContainText('Question: What about sustained practice and dispassion?');
  await page.getByLabel('Include publication matter and contents').check();
  for (const query of ['metadataonly', 'not zirconium', 'contentsonly', 'kindonly', 'abhyās', 'unfindable']) {
    await ask(query);
    await expect(results).toContainText('Insufficient retrieved evidence');
    await expect(results).toContainText('Passage text matches (0 match all search terms) · 0');
  }
  await ask('not');
  await expect(results).toContainText('No usable search terms');
  await ask('');
  await expect(results).toContainText('No usable search terms');
  await byButton(graph, 'Clear question').click();
  await expect(question).toBeFocused();
  await expect(results).toBeEmpty();
});

test('inquiry surfaces nearby source context while retaining weaker text candidates', async ({ page }) => {
  await openDesk(page);
  const fixture = structuredClone(studyData);
  fixture.passages.push({ ...fixture.passages[5], id: 'B4', locator: 'Synthetic block B4',
    text: 'Karma–Yoga and fruit appear together as labels in this invented fixture.' });
  await openCorpus(page, fixture);
  const graph = explorer(page);
  await byButton(graph, 'Inquiry desk').click();
  await graph.getByRole('textbox', { name: 'What would you like to investigate?' }).fill('Karma Yoga and fruit');
  await byButton(graph, 'Find source material').click();
  const groups = graph.locator('.inquiry-evidence');
  await expect(groups.nth(0)).toContainText('Passage text matches (1 match all search terms) · 2');
  await expect(groups.nth(1)).toContainText('Vocabulary expansion matches · 2');
  for (const group of [groups.nth(0), groups.nth(1)]) {
    const candidates = group.getByRole('button');
    await expect(candidates.first()).toHaveAccessibleName(/Synthetic block B4/);
    await expect(candidates.nth(1)).toHaveAccessibleName(/Synthetic block B2/);
  }
  await groups.nth(1).getByRole('button').first().click();
  await expect(reader(page).locator('blockquote mark')).toHaveText('Karma–Yoga');
});
