import {
  test, expect, openDesk, openCorpus, openBlock, openEditor, selectText, confirmNext,
  byButton, explorer, reader, reviewStatus, editionFilter, exportNotebook, importNotebook,
  vocabularyId, gateOperation
} from './desk-fixture.mjs';
import { studyData, second, repeatedText } from './synthetic.mjs';

const rationale = 'Synthetic QA rationale for this exact selection.';

async function draftAssociation(page, concept = 'abhyasa') {
  await openBlock(page, 'A1');
  const editor = await openEditor(page);
  await editor.concept.selectOption(vocabularyId(concept));
  await selectText(editor.source, concept === 'abhyasa' ? 'abhyāsa' : 'vairāgya');
  await editor.note.fill(rationale);
  await editor.attestation.check();
  return editor;
}

test('a private association requires a span, rationale and renewed attestation, and keeps the second exact occurrence', async ({ page }) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  await openBlock(page, 'A1');
  const editor = await openEditor(page);
  await editor.concept.selectOption(vocabularyId('abhyasa'));
  await editor.submit.click();
  await expect(editor.message).toContainText('Select a supporting span');
  await selectText(editor.source);
  await editor.submit.click();
  await expect(editor.message).toContainText('Confirm that you checked');
  await editor.attestation.check();
  await editor.submit.click();
  await expect(editor.message).toContainText('Enter a review rationale');
  await editor.note.fill(rationale);
  await editor.submit.click();
  await expect(editor.message).toContainText('changed since confirmation');
  await expect(editor.attestation).not.toBeChecked();
  await editor.attestation.check();
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('1 local associations · 0 local relationships');
  const notebook = await exportNotebook(page);
  const start = repeatedText.lastIndexOf('abhyāsa');
  expect(notebook.version).toBe(1);
  expect(notebook.reviews).toMatchObject([{ start, end: start + 'abhyāsa'.length, quote: 'abhyāsa', note: rationale }]);
  const mark = reader(page).locator('blockquote mark');
  await expect(mark).toHaveText('abhyāsa');
  expect(await mark.evaluate(node => node.previousSibling.textContent)).toBe(repeatedText.slice(0, start));
});

test('co-occurrence and two associations create no edges, while explicit relationships keep their direction and version', async ({ page }, info) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  let editor = await draftAssociation(page);
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('1 local associations');
  editor = await draftAssociation(page, 'vairagya');
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('2 local associations · 0 local relationships');
  const graph = explorer(page);
  await byButton(graph, 'Open vocabulary atlas').click();
  await expect(graph.locator('svg path')).toHaveCount(0);
  await expect(graph).toContainText('No local relationships yet');
  await openBlock(page, 'A1');
  editor = await openEditor(page);
  await editor.concept.selectOption(vocabularyId('abhyasa'));
  await editor.target.selectOption(vocabularyId('abhyasa'));
  await selectText(editor.source);
  await editor.note.fill(rationale);
  await editor.attestation.check();
  await editor.submit.click();
  await expect(editor.message).toContainText('Choose a different target concept');
  const discard = confirmNext(page, 'previous concept selection', true);
  await editor.target.selectOption(vocabularyId('vairagya'));
  await discard;
  await selectText(editor.source, 'Second abhyāsa and vairāgya');
  await editor.note.fill('Test record about literal ordering in this invented sentence.');
  await editor.attestation.check();
  await editor.submit.click();
  await expect(editor.message).toContainText('Describe the direction');
  await editor.label.fill('precedes in this test sentence');
  await editor.attestation.uncheck();
  await editor.attestation.check();
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('2 local associations · 1 local relationships');
  await expect(graph).toContainText('Abhyāsa → precedes in this test sentence → Vairāgya');
  await graph.getByText('Compare editions', { exact: true }).click();
  await expect(byButton(graph, /^Synthetic amber.*1 literal matches · 1 local associations · 1 local relationships/)).toBeVisible();
  await byButton(graph, 'Explore Vairāgya').click();
  await expect(graph).toContainText('Abhyāsa → precedes in this test sentence → Vairāgya');
  await byButton(graph, 'Inspect local relationship evidence').click();
  await expect(reader(page).locator('blockquote mark')).toHaveText('Second abhyāsa and vairāgya');
  await expect(reader(page)).toContainText('User interpretation of this source');
  const notebook = await exportNotebook(page);
  expect(notebook.version).toBe(2);
  expect(notebook.reviews.at(-1)).toMatchObject({ conceptId: vocabularyId('abhyasa'), targetConceptId: vocabularyId('vairagya') });
  const replace = confirmNext(page, 'Discard the current review notebook or unsaved draft', true);
  await importNotebook(page, notebook);
  await replace;
  await expect(reviewStatus(page)).toContainText('2 local associations · 1 local relationships. Private notebook loaded.');
  await byButton(graph, 'Open vocabulary atlas').click();
  await expect(graph.locator('svg path')).toHaveCount(1);
  await expect(graph.getByText('Abhyāsa → Vairāgya · 1 records', { exact: true })).toBeVisible();
  await expect(graph.getByText(/Vairāgya → Abhyāsa/)).toHaveCount(0);
  await graph.screenshot({ path: info.outputPath('synthetic-vocabulary-atlas.png') });

  // A 1,280 px desktop viewport has 640 CSS pixels across at 200% page zoom.
  await page.setViewportSize({ width: 640, height: 480 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
  await expect(graph.locator('svg path')).toHaveCount(0);
  await graph.getByText('Abhyāsa → Vairāgya · 1 records', { exact: true }).press('Enter');
  await byButton(graph, 'Inspect source evidence').press('Enter');
  await expect(reader(page).getByRole('heading', { name: 'Reader' })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await reader(page).screenshot({ path: info.outputPath('synthetic-narrow-reader.png') });
  await editionFilter(page).selectOption(second.id);
  await expect(graph.getByText('Abhyāsa → Vairāgya · 1 records', { exact: true })).toHaveCount(0);
});

test('draft cancel and accept work for concept and passage navigation, and pending validation cannot commit stale data', async ({ page }) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  let editor = await draftAssociation(page);
  let dialog = confirmNext(page, 'previous concept selection', false);
  await editor.target.selectOption(vocabularyId('vairagya'));
  await dialog;
  await expect(editor.target).toHaveValue('');
  await expect(editor.note).toHaveValue(rationale);
  dialog = confirmNext(page, 'Discard the unsaved review draft', false);
  await byButton(reader(page), 'Next passage').click();
  await dialog;
  await expect(editor.note).toHaveValue(rationale);
  let pending = await gateOperation(page, 'digest');
  await editor.submit.click();
  await pending.started();
  await editor.note.fill('Changed while hashing');
  await pending.release();
  await expect(editor.message).toContainText('Review changed during validation');
  await expect(reviewStatus(page)).toContainText('0 local associations');
  await editor.attestation.uncheck();
  await editor.attestation.check();
  pending = await gateOperation(page, 'digest');
  await editor.submit.click();
  await pending.started();
  dialog = confirmNext(page, 'Discard the unsaved review draft', true);
  await byButton(reader(page), 'Next passage').click();
  await dialog;
  await pending.release();
  await expect(reader(page)).toContainText('Synthetic block A2');
  await expect(reviewStatus(page)).toContainText('0 local associations · 0 local relationships');
  await expect(await exportNotebook(page)).toMatchObject({ reviews: [] });
});

test('notebook replacements are atomic across stale fingerprints, a newer upload and concurrent edits', async ({ page }) => {
  await openDesk(page);
  await openCorpus(page, studyData);
  let editor = await draftAssociation(page);
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('1 local associations');
  const saved = await exportNotebook(page);
  const stale = structuredClone(saved);
  stale.reviews[0].fingerprint = '0'.repeat(64);
  await importNotebook(page, stale);
  await expect(reviewStatus(page)).toContainText('Notebook rejected; previous reviews unchanged');
  expect(await exportNotebook(page)).toEqual(saved);

  const empty = { ...saved, reviews: [] };
  let pending = await gateOperation(page, 'text', 'old-notebook.json');
  await importNotebook(page, stale, 'old-notebook.json');
  await pending.started();
  let dialog = confirmNext(page, 'Discard the current review notebook or unsaved draft', true);
  await importNotebook(page, saved);
  await dialog;
  await expect(reviewStatus(page)).toContainText('Private notebook loaded');
  await pending.release();
  await expect(reviewStatus(page)).toContainText('Private notebook loaded');

  pending = await gateOperation(page, 'text', 'pending-notebook.json');
  await importNotebook(page, empty, 'pending-notebook.json');
  await pending.started();
  editor = await draftAssociation(page, 'vairagya');
  await editor.submit.click();
  await expect(reviewStatus(page)).toContainText('2 local associations');
  await pending.release();
  await expect(reviewStatus(page)).toContainText('Notebook import cancelled because local reviews changed');
  await expect(reviewStatus(page)).toContainText('2 local associations');

  // The original span still exists, but the full passage fingerprint has changed.
  const changedCorpus = structuredClone(studyData);
  changedCorpus.passages[0].text += ' New synthetic context.';
  dialog = confirmNext(page, 'Discard the current review notebook or unsaved draft', true);
  await openCorpus(page, changedCorpus);
  await dialog;
  await importNotebook(page, saved);
  await expect(reviewStatus(page)).toContainText('0 local associations · 0 local relationships. Notebook rejected');
});
