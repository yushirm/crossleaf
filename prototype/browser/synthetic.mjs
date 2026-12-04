import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export function work(index, title = `Synthetic volume ${index + 1}`) {
  return {
    id: `edition-${index.toString(16).padStart(24, '0')}`,
    title, author: 'Synthetic fixture author', edition: `Test edition ${index + 1}`, language: 'en',
    sourceType: 'Synthetic study notes', source: 'Original Crossleaf QA fixture', rights: 'local',
    rightsNotice: 'Original synthetic test text, Apache-2.0. Local-only status exercises the private import path.'
  };
}

export function passage(edition, id, text, extra = {}) {
  return { id, workId: edition.id, locator: `Synthetic block ${id}`, text, conceptIds: [], ...extra };
}

export function sourceOnly(works, passages) {
  return { version: 1, works, passages, concepts: [], relationships: [] };
}

export const first = work(0, 'Synthetic amber');
export const second = work(1, 'Synthetic indigo metadataonly');
export const originalURL = 'https://synthetic.invalid/amber';
export const originalHash = 'a'.repeat(64);
export const repeatedText = '🪷 Test marker abhyāsa.\r\nSecond abhyāsa and vairāgya appear as labels only.';
export const studyData = sourceOnly([first, second], [
  passage(first, 'A1', repeatedText, { source: { url: originalURL, sha256: originalHash, block: 1 } }),
  passage(first, 'A2', 'Contents marker: abhyāsa and contentsonly.', { role: 'contents' }),
  passage(first, 'A3', 'Another contents marker: abhyāsa and kindonly.', { structure: { kind: 'contents' } }),
  passage(first, 'A4', 'This marker does not contain the invented query subject.'),
  passage(second, 'B1', 'The test records viveka and abhyāsa as separate labels.'),
  passage(second, 'B2', 'Dharma and karma–yoga appear here as test labels.'),
  passage(second, 'B3', 'A vairāgyamarker demonstrates a partial-token near miss.')
]);

// Write only generated data in Playwright's per-test directory.
export async function writeCompiledLibrary(directory, { corruptLastPack = false } = {}) {
  const catalogue = { schema_version: 1, editions: {}, files: {}, active_file_ids: [] };
  const report = { language: 'English', editions: [] };
  const write = async (relative, data) => {
    const path = join(directory, relative);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(data));
  };
  for (const edition of studyData.works) {
    const fileId = `file-${edition.id}`;
    const url = edition === first ? originalURL : 'https://synthetic.invalid/indigo';
    const passages = studyData.passages.filter(p => p.workId === edition.id).map((p, index) => ({
      ...p, source: { url, fileId, sha256: originalHash, block: index + 1 }
    }));
    const compiledEdition = { ...edition, language: 'english' };
    const pack = sourceOnly([compiledEdition], passages);
    const sha256 = createHash('sha256').update(JSON.stringify(pack)).digest('hex');
    const path = `compiled/sivananda/${edition.id}-${sha256}.json`;
    await write(path, corruptLastPack && edition === second ? { ...pack, altered: true } : pack);
    catalogue.editions[edition.id] = { title: edition.title, language: compiledEdition.language, rights: { local_access: 'publisher_offers_free_access' } };
    catalogue.files[fileId] = { edition_id: edition.id, status: 'downloaded', format: 'html', sha256: originalHash, download_url: url };
    catalogue.active_file_ids.push(fileId);
    report.editions.push({ edition: edition.id, title: edition.title, files: [fileId], sha256, path, passages: passages.length });
  }
  await write('catalogue/sivananda.json', catalogue);
  await write('reports/sivananda-compile.json', report);
  await write('originals/unreferenced.json', { sentinel: 'This synthetic original must never be read.' });
  return directory;
}
