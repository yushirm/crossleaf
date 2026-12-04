import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCorpus, searchCorpus, conceptContext, evidenceParts, loadCompiledLibrary, adjacentPassages } from './core.mjs';

import { withStudyVocabulary, vocabularyMentions } from './vocabulary.mjs';

import { makeReview, sourceSelection, reviewKey, reviewNotebook, serializeReviewNotebook, readReviewNotebook, reviewedConnections, relationshipNeighbours, REVIEW_LIMIT } from './reviews.mjs';

import { atlasOverview, editionEvidence, atlasGuides, editionScope } from './atlas.mjs';

import { emptyComparison, pinPassage, clearComparisonSlot, comparisonSources, comparisonSlotLabel } from './comparison.mjs';

import { studyJourneys, journeyEvidence, setStepRead, reviewConceptDefault, journeyEvidenceLabel, journeyConcept, resumeJourneyStep } from './journeys.mjs';

import { questionTerms, inquiryConcepts, retrieveInquiry, INQUIRY_RESULT_LIMIT, inquiryDraftStatus, inquiryPreview } from './inquiry.mjs';

const fixture = JSON.parse(await readFile(new URL('./demo.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(fixture);
test('optional passage structure rejects dangling headings and non-string lines', () => {
  for (const structure of [{ headings: ['missing'] }, { lines: [42, 'text'] }, { headingLevel: 7 }, null]) {
    const data = copy();
    data.passages[0].structure = structure;
    assert.throws(() => validateCorpus(data), /structure|heading/i);
  }
  assert.equal(validateCorpus(copy()).passages.size, fixture.passages.length);
});
test('search → concept → relationship → exact source span', () => {
  const corpus = validateCorpus(copy(), { publicOnly: true });
  const found = searchCorpus(corpus, 'vairagya');
  assert.equal(found.concepts[0].id, 'vairagya');
  const context = conceptContext(corpus, 'vairagya');
  const evidence = evidenceParts(corpus, context.incoming[0].id);
  assert.equal(evidence.passage.id, 'p1');
  assert.equal(evidence.before + evidence.quote + evidence.after, evidence.passage.text);
  assert.equal(evidence.work.author, fixture.works[0].author);
});
test('a real quote without support remains explicitly unreviewed', () => {
  const corpus = validateCorpus(copy());
  const edge = conceptContext(corpus, 'karma').outgoing[0];
  assert.equal(edge.status, 'unreviewed');
  assert.equal(evidenceParts(corpus, edge.id).status, 'unreviewed');
});
test('reject dangling, mismatched, malformed and duplicate records', () => {
  for (const change of [
    data => { data.relationships[0].evidence.quote = 'invented quote'; },
    data => { data.relationships[0].evidence.start++; },
    data => { delete data.relationships[0].reviewNote; },
    data => { delete data.works[0].source; },
    data => { data.relationships[0].evidence.passageId = 'missing'; },
    data => { data.relationships[0].to = 'missing'; },
    data => { data.passages[0].workId = 'missing'; },
    data => { data.passages.push(data.passages[0]); },
    data => { data.concepts[0].aliases = null; }
  ]) {
    const data = copy(); change(data);
    assert.throws(() => validateCorpus(data));
  }
});
test('unknown or local rights never enter the public bundle', () => {
  for (const rights of ['unknown', 'local', 'pending', 'restricted']) {
    const data = copy(); data.works[0].rights = rights;
    assert.equal(validateCorpus(data).works.size, 1);
    assert.throws(() => validateCorpus(data, { publicOnly: true }), /uncleared/);
  }
});
test('repeated imports replace rather than accumulate records', () => {
  let corpus = validateCorpus(copy());
  const count = corpus.passages.size;
  corpus = validateCorpus(copy());
  assert.equal(corpus.passages.size, count);
  const malformed = copy(); malformed.version = 2;
  assert.throws(() => { corpus = validateCorpus(malformed); });
  assert.equal(corpus.passages.size, count);
});
test('search is accent-insensitive and handles empty/no-match input', () => {
  const corpus = validateCorpus(copy());
  assert.equal(searchCorpus(corpus, 'ABHYASA').concepts[0].id, 'abhyasa');
  assert.equal(searchCorpus(corpus, '  ').concepts.length, fixture.concepts.length);
  assert.equal(searchCorpus(corpus, 'no-such-term').passages.length, 0);
});


test('empty relationships are valid before review', () => {
  const data = copy(); data.relationships = [];
  const corpus = validateCorpus(data);
  assert.equal(conceptContext(corpus, 'vairagya').incoming.length, 0);
});
test('explicit evidence offsets select the intended repeated quote', () => {
  const data = copy();
  const edge = data.relationships[0];
  const passage = data.passages.find(p => p.id === edge.evidence.passageId);
  passage.text += ' ' + edge.evidence.quote;
  edge.evidence.start = passage.text.lastIndexOf(edge.evidence.quote);
  edge.evidence.end = edge.evidence.start + edge.evidence.quote.length;
  const evidence = evidenceParts(validateCorpus(data), edge.id);
  assert.equal(evidence.before.length, edge.evidence.start);
  assert.equal(evidence.after, '');
});

test('Latin accent folding preserves Devanagari vowel signs in concepts and passages', () => {
  const data = copy();
  data.concepts.push({ id: 'child', label: 'बाल', aliases: [] }, { id: 'strength', label: 'बल', aliases: [] });
  data.passages.push(
    { id: 'child-p', workId: 'demo', locator: 'Child', text: 'बाल', conceptIds: ['child'] },
    { id: 'strength-p', workId: 'demo', locator: 'Strength', text: 'बल', conceptIds: ['strength'] }
  );
  const corpus = validateCorpus(data);
  for (const [query, id] of [['बाल', 'child'], ['बल', 'strength']]) {
    const found = searchCorpus(corpus, query);
    assert.deepEqual(found.concepts.map(c => c.id), [id]);
    assert.deepEqual(found.passages.map(p => p.id), [id + '-p']);
  }
  assert.equal(searchCorpus(corpus, 'abhyasa').concepts[0].id, 'abhyasa');
  assert.equal(searchCorpus(corpus, 'abhyāsa'.normalize('NFD')).concepts[0].id, 'abhyasa');
});

test('optional review notes must be nonempty strings', () => {
  for (const value of [{ text: 'Needs review' }, null, '', '  ', 123]) {
    const data = copy();
    data.relationships[1].reviewNote = value;
    assert.throws(() => validateCorpus(data), /Invalid review rationale/);
  }
  const data = copy();
  delete data.relationships[1].reviewNote;
  assert.doesNotThrow(() => validateCorpus(data));
  delete data.relationships[0].reviewNote;
  assert.throws(() => validateCorpus(data), /Missing review rationale/);
});

test('a source-only edition is readable before concept review', () => {
  const data = copy(); data.concepts = []; data.relationships = [];
  for (const passage of data.passages) passage.conceptIds = [];
  const corpus = validateCorpus(data);
  assert.equal(corpus.concepts.size, 0);
  assert.equal(searchCorpus(corpus, 'practice').passages.length, 1);
});

async function libraryFixture() {
  const files = [];
  const report = { language: 'English', editions: [] };
  const catalogue = { schema_version: 1, editions: {}, files: {}, active_file_ids: [] };
  const add = (path, data) => {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const file = { webkitRelativePath: 'crossleaf-data/' + path, size: bytes.length,
      arrayBuffer: async () => bytes.buffer };
    files.push(file);
    return file;
  };
  for (const letter of ['a', 'b']) {
    const id = 'edition-' + letter.repeat(24);
    const fileId = 'file-' + letter;
    const sha256 = letter.repeat(64);
    const source = { fileId, sha256, url: 'https://example.org/' + letter, block: 1, member: null };
    const work = { ...fixture.works[0], id, title: 'Synthetic book ' + letter, language: 'English', rights: 'local' };
    const pack = { version: 1, works: [work], concepts: [], relationships: [], passages: [
      { id: letter + '-1', workId: id, locator: 'block 1', text: 'Practice abhyāsa बाल', conceptIds: [], source },
      { id: letter + '-2', workId: id, locator: 'block 2', text: 'Further passage', conceptIds: [], source: { ...source, block: 2 } }
    ] };
    const bytes = new TextEncoder().encode(JSON.stringify(pack));
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    const path = 'compiled/sivananda/' + id + '-' + digest + '.json';
    add(path, pack);
    report.editions.push({ edition: id, title: work.title, path, sha256: digest, passages: 2, files: [fileId] });
    catalogue.editions[id] = { title: work.title, language: 'English', rights: { local_access: 'publisher_offers_free_access' } };
    catalogue.files[fileId] = { edition_id: id, sha256, download_url: source.url, status: 'downloaded', format: 'html' };
    catalogue.active_file_ids.push(fileId);
  }
  const refresh = () => {
    for (const suffix of ['reports/sivananda-compile.json', 'catalogue/sivananda.json']) {
      const old = files.findIndex(f => f.webkitRelativePath.endsWith('/' + suffix));
      if (old >= 0) files.splice(old, 1);
    }
    add('reports/sivananda-compile.json', report);
    add('catalogue/sivananda.json', catalogue);
  };
  refresh();
  for (const path of ['originals/private.html', 'compiled/sivananda/retired.json']) {
    files.push({ webkitRelativePath: 'crossleaf-data/' + path, size: 10, arrayBuffer: async () => { throw new Error('Unreferenced file opened'); } });
  }
  return { files, report, catalogue, refresh };
}

test('current library imports multiple verified packs and searches across editions', async () => {
  const { files } = await libraryFixture();
  const corpus = await loadCompiledLibrary(files);
  assert.equal(corpus.works.size, 2);
  assert.equal(corpus.passages.size, 4);
  assert.deepEqual(searchCorpus(corpus, 'ABHYASA बाल').passages.map(p => p.id), ['a-1', 'b-1']);
  assert.deepEqual(searchCorpus(corpus, 'abhyasa', { workId: 'edition-' + 'b'.repeat(24) }).passages.map(p => p.id), ['b-1']);
  assert.equal(adjacentPassages(corpus, 'a-1').next.id, 'a-2');
  assert.equal(adjacentPassages(corpus, 'a-2').next, undefined);
  assert.equal(adjacentPassages(corpus, 'b-1').previous, undefined);
  assert.equal((await loadCompiledLibrary(files)).passages.size, 4);
});

test('library fails closed on stale rights, inactive sources, bad counts, missing or modified packs', async () => {
  for (const [change, error] of [
    [f => { f.catalogue.editions[f.report.editions[0].edition].rights.local_access = null; }, /local access/],
    [f => { f.catalogue.active_file_ids = []; }, /no longer eligible/],
    [f => { f.catalogue.files['file-a'].sha256 = 'c'.repeat(64); }, /provenance mismatch/],
    [f => { f.report.editions[0].passages++; }, /count mismatch/],
    [f => { f.report.editions[0].path = 'originals/private.html'; }, /Unexpected compiled pack path/],
    [f => { f.report.editions.push(f.report.editions[0]); }, /Duplicate edition/],
    [f => { f.files.splice(f.files.findIndex(file => file.webkitRelativePath.endsWith(f.report.editions[0].path)), 1); }, /Missing current pack/],
    [f => { const file = f.files.find(file => file.webkitRelativePath.endsWith(f.report.editions[0].path)); file.arrayBuffer = async () => new TextEncoder().encode('{}').buffer; }, /hash mismatch/]
  ]) {
    const f = await libraryFixture();
    change(f);
    f.refresh();
    await assert.rejects(loadCompiledLibrary(f.files), error);
  }
});

test('folder import accepts the real compiler output with lowercase English metadata', async t => {
  const root = await mkdtemp(join(tmpdir(), 'crossleaf-roundtrip-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const edition = 'edition-' + 'a'.repeat(24);
  const originalPath = 'originals/sivananda/html/example.html';
  const html = '<html><body><main><p>Synthetic abhyāsa passage.</p></main></body></html>';
  const sha256 = createHash('sha256').update(html).digest('hex');
  const catalogue = {
    schema_version: 1, sources: {}, leads: {},
    works: { 'work-a': { id: 'work-a', author: 'Synthetic author' } },
    editions: { [edition]: { id: edition, work_id: 'work-a', title: 'Synthetic book',
      language: 'english', publisher: 'Example', variant: 'web',
      source_urls: ['https://example.org/book'], rights: { local_access: 'publisher_offers_free_access', public_redistribution: 'unreviewed' } } },
    files: { 'file-a': { id: 'file-a', edition_id: edition, format: 'html', status: 'downloaded',
      local_path: originalPath, sha256, download_url: 'https://example.org/book' } }
  };
  const write = async (path, contents) => {
    const destination = join(root, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  };
  await write(originalPath, html);
  await write('catalogue/sivananda.json', JSON.stringify(catalogue));
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
  execFileSync(python, [fileURLToPath(new URL('../scripts/compile_sivananda.py', import.meta.url)), '--root', root]);
  const reportPath = 'reports/sivananda-compile.json';
  const report = JSON.parse(await readFile(join(root, reportPath), 'utf8'));
  assert.equal(report.editions.length, 1);
  const paths = [reportPath, 'catalogue/sivananda.json', report.editions[0].path];
  const files = await Promise.all(paths.map(async path => {
    const bytes = Uint8Array.from(await readFile(join(root, path)));
    return { webkitRelativePath: 'crossleaf-data/' + path, size: bytes.length, arrayBuffer: async () => bytes.buffer };
  }));
  const corpus = await loadCompiledLibrary(files);
  assert.equal(corpus.works.get(edition).language, 'english');
  assert.equal(searchCorpus(corpus, 'abhyasa').passages[0].text, 'Synthetic abhyāsa passage.');
});

test('a pack language differing from its catalogue language is rejected', async () => {
  const f = await libraryFixture();
  f.catalogue.editions[f.report.editions[0].edition].language = 'english';
  f.refresh();
  await assert.rejects(loadCompiledLibrary(f.files), /Pack metadata mismatch/);
});

test('inactive or otherwise ineligible source blocks the pack before any read', async () => {
  for (const change of [
    f => { f.catalogue.active_file_ids = []; },
    f => { f.catalogue.files['file-a'].status = 'failed'; },
    f => { f.catalogue.files['file-a'].edition_id = f.report.editions[1].edition; },
    f => { f.report.editions[0].files = []; }
  ]) {
    const f = await libraryFixture();
    const file = f.files.find(file => file.webkitRelativePath.endsWith(f.report.editions[0].path));
    let reads = 0;
    const read = file.arrayBuffer;
    file.arrayBuffer = async () => { reads++; return read(); };
    change(f);
    f.refresh();
    await assert.rejects(loadCompiledLibrary(f.files), /no longer eligible|Invalid report source files/);
    assert.equal(reads, 0);
  }
});

test('cancelling a folder load stops further reads and never returns a partial corpus', async () => {
  const f = await libraryFixture();
  const controller = new AbortController();
  const first = f.files.find(file => file.webkitRelativePath.endsWith(f.report.editions[0].path));
  const second = f.files.find(file => file.webkitRelativePath.endsWith(f.report.editions[1].path));
  const readFirst = first.arrayBuffer;
  let firstReads = 0;
  let secondReads = 0;
  first.arrayBuffer = async () => {
    firstReads++;
    const bytes = await readFirst();
    controller.abort();
    return bytes;
  };
  const readSecond = second.arrayBuffer;
  second.arrayBuffer = async () => { secondReads++; return readSecond(); };
  await assert.rejects(loadCompiledLibrary(f.files, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(firstReads, 1);
  assert.equal(secondReads, 0);
  await assert.rejects(loadCompiledLibrary(f.files, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(firstReads, 1);
  const replacement = await loadCompiledLibrary(f.files);
  assert.equal(replacement.passages.size, 4);
});

test('study search excludes labelled structural blocks but preserves source navigation', () => {
  const data = copy();
  const workId = data.works[0].id;
  data.passages.unshift(
    { id: 'front', workId, locator: 'block 1', text: 'Practice copyright', role: 'publication', conceptIds: [] },
    { id: 'toc', workId, locator: 'block 2', text: 'Practice', role: 'contents', conceptIds: [] },
    { id: 'short', workId, locator: 'block 3', text: 'Om', conceptIds: [] }
  );
  const corpus = validateCorpus(data);
  assert(!searchCorpus(corpus, 'practice').passages.some(p => p.role));
  assert.deepEqual(searchCorpus(corpus, 'practice', { includeStructural: true }).passages.filter(p => p.role).map(p => p.id), ['front', 'toc']);
  assert.equal(searchCorpus(corpus, 'Om').passages[0].id, 'short');
  assert.equal(adjacentPassages(corpus, 'front').next.id, 'toc');
  data.passages[0].role = 'discard';
  assert.throws(() => validateCorpus(data), /Invalid structural passage role/);
});


function vocabularyFixture() {
  const data = copy();
  data.concepts = [];
  data.relationships = [];
  data.works.push({ ...data.works[0], id: 'second', title: 'Karma Yoga title only' });
  data.passages = [
    { id: 'literal', workId: 'demo', locator: 'one', text: 'An example: KARMA–YOGA, and Vaira\u0304gya.', conceptIds: [] },
    { id: 'substring', workId: 'demo', locator: 'two', text: 'Karmayogam and avairagya are not exact tokens.', conceptIds: [] },
    { id: 'punctuation', workId: 'demo', locator: 'three', text: 'Karma. Yoga.', conceptIds: [] },
    { id: 'structural', workId: 'demo', locator: 'four', text: 'Karma Yoga', role: 'contents', conceptIds: [] },
    { id: 'indic', workId: 'second', locator: 'five', text: 'Example: कर्मयोग and कर्म.', conceptIds: [] },
    { id: 'metadata', workId: 'second', locator: 'Karma Yoga', text: 'No relevant terms.', conceptIds: [] },
    { id: 'joined', workId: 'second', locator: 'six', text: 'Karmayoga', conceptIds: [] },
    { id: 'accent', workId: 'second', locator: 'seven', text: 'Vairāgya and Moksha', conceptIds: [] }
  ];
  return validateCorpus(data);
}

test('source-only imports gain a search vocabulary without changing source records or relationships', () => {
  const source = vocabularyFixture();
  const enriched = withStudyVocabulary(source);
  assert.equal(source.concepts.size, 0);
  assert.equal(enriched.concepts.size, 14);
  assert.equal(enriched.passages, source.passages);
  assert.equal(enriched.relationships.size, 0);
  assert.equal(enriched.works, source.works);
  assert(source.passages.values().next().value.conceptIds.length === 0);
  assert.equal(searchCorpus(enriched, 'dispassion').concepts[0].id, 'vocabulary-vairagya');
  const supplied = validateCorpus(copy());
  assert.equal(withStudyVocabulary(supplied), supplied);
});

test('literal mentions use whole words, supported phrase separators and original UTF-16 spans', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const matches = vocabularyMentions(corpus, 'vocabulary-karma-yoga');
  assert.deepEqual(matches.map(m => m.passage.id), ['literal', 'indic', 'joined']);
  assert.deepEqual(matches.map(m => m.quote), ['KARMA–YOGA', 'कर्मयोग', 'Karmayoga']);
  for (const match of [...matches, ...vocabularyMentions(corpus, 'vocabulary-vairagya')]) {
    assert.equal(match.passage.text.slice(match.start, match.end), match.quote);
  }
  assert.deepEqual(vocabularyMentions(corpus, 'vocabulary-vairagya').map(m => m.passage.id), ['literal', 'accent']);
  assert.equal(vocabularyMentions(corpus, 'vocabulary-vairagya')[0].quote, 'Vaira\u0304gya');
  assert.deepEqual(vocabularyMentions(corpus, 'vocabulary-karma-yoga', { workId: 'second' }).map(m => m.passage.id), ['indic', 'joined']);
  assert.deepEqual(vocabularyMentions(corpus, 'vocabulary-karma-yoga', { includeStructural: true }).map(m => m.passage.id), ['literal', 'structural', 'indic', 'joined']);
  assert.throws(() => vocabularyMentions(corpus, 'unknown'), /Unknown/);
});

test('vocabulary lookups are isolated between imports', () => {
  const first = withStudyVocabulary(vocabularyFixture());
  const second = withStudyVocabulary(vocabularyFixture());
  second.passages.delete('literal');
  assert.equal(vocabularyMentions(first, 'vocabulary-karma-yoga').length, 3);
  assert.equal(vocabularyMentions(second, 'vocabulary-karma-yoga').length, 2);
  assert.equal(first.relationships.size, 0);
});


test('vocabulary handles dash variants and Indic join controls without matching part of a compound', () => {
  const source = vocabularyFixture();
  source.passages.set('joiner', { id: 'joiner', workId: 'demo', locator: 'eight', text: 'कर्म\u200dयोग', conceptIds: [] });
  const corpus = withStudyVocabulary(source);
  for (const query of ['Karma–Yoga', 'Karma‑Yoga', 'Karma   Yoga', 'कर्म\u200dयोग']) {
    assert(searchCorpus(corpus, query).concepts.some(c => c.id === 'vocabulary-karma-yoga'));
  }
  const match = vocabularyMentions(corpus, 'vocabulary-karma-yoga').find(m => m.passage.id === 'joiner');
  assert.equal(match.quote, 'कर्म\u200dयोग');
  assert.equal(match.passage.text.slice(match.start, match.end), match.quote);
  assert(!vocabularyMentions(corpus, 'vocabulary-karma').some(m => m.passage.id === 'joiner'));
});


test('editorial glosses and title matches never become source mention evidence', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const results = searchCorpus(corpus, 'Karma Yoga');
  assert(results.passages.some(p => p.id === 'metadata'));
  assert(!vocabularyMentions(corpus, 'vocabulary-karma-yoga').some(m => m.passage.id === 'metadata'));
  assert.equal(searchCorpus(corpus, 'liberation').concepts[0].id, 'vocabulary-moksha');
  assert.equal(searchCorpus(corpus, 'liberation').passages.length, 0);
  assert.deepEqual(vocabularyMentions(corpus, 'vocabulary-moksha').map(m => m.quote), ['Moksha']);
});


test('private associations require an exact selection, original-check attestation and rationale', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const input = { conceptId: 'vocabulary-moksha', passageId: 'accent', start: 0, end: 8,
    note: 'Synthetic review rationale.', checkedOriginal: true };
  const review = await makeReview(corpus, input);
  assert.equal(review.quote, corpus.passages.get('accent').text.slice(0, 8));
  assert.equal(review.fingerprint.length, 64);
  assert.deepEqual(corpus.passages.get('accent').conceptIds, []);
  assert.equal(corpus.relationships.size, 0);
  for (const change of [{ checkedOriginal: false }, { note: ' ' }, { start: -1 }, { end: 0 },
    { end: 999 }, { conceptId: 'missing' }, { passageId: 'missing' }, { passageId: 'structural' }]) {
    await assert.rejects(makeReview(corpus, { ...input, ...change }));
  }
});

test('private notebook round-trips and rejects stale source, duplicates and changed evidence atomically', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const review = await makeReview(corpus, { conceptId: 'vocabulary-vairagya', passageId: 'literal',
    start: 12, end: 22, note: 'Synthetic rationale.', checkedOriginal: true });
  const notebook = reviewNotebook(new Map([[reviewKey(review.conceptId, review.passageId), review]]));
  const restored = await readReviewNotebook(corpus, JSON.parse(JSON.stringify(notebook)));
  assert.deepEqual([...restored.values()], [review]);
  for (const invalid of [
    { ...notebook, reviews: [review, review] },
    { ...notebook, reviews: [{ ...review, quote: 'invented text' }] },
    { ...notebook, reviews: [{ ...review, checkedOriginal: false }] },
    { ...notebook, version: 3 }
  ]) await assert.rejects(readReviewNotebook(corpus, invalid));
  const changed = withStudyVocabulary(vocabularyFixture());
  changed.passages.get('literal').text += ' Changed outside the selected span.';
  await assert.rejects(readReviewNotebook(changed, notebook), /source has changed/);
  const differentSource = withStudyVocabulary(vocabularyFixture());
  differentSource.works.get('demo').source = 'Different synthetic source';
  await assert.rejects(readReviewNotebook(differentSource, notebook), /source has changed/);
  assert.deepEqual([...restored.values()], [review]);
});

test('textarea selections preserve repeated quotes and original CRLF offsets', () => {
  const text = 'Same\r\nSame\rLast';
  const span = sourceSelection(text, 5, 9);
  assert.deepEqual(span, { start: 6, end: 10 });
  assert.equal(text.slice(span.start, span.end), 'Same');
  assert.deepEqual(sourceSelection(text, 4, 5), { start: 4, end: 6 });
  assert.throws(() => sourceSelection(text, 0, 0));
});


test('review spans cannot split Unicode surrogate pairs or CRLF line endings', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const passage = corpus.passages.get('accent');
  passage.text = 'A😀\r\nB';
  const draft = { conceptId: 'vocabulary-moksha', passageId: 'accent',
    note: 'Synthetic rationale.', checkedOriginal: true };
  for (const [start, end] of [[0, 2], [2, 3], [0, 4], [4, 6]]) {
    await assert.rejects(makeReview(corpus, { ...draft, start, end }), /splits/);
  }
  const review = await makeReview(corpus, { ...draft, start: 1, end: 5 });
  assert.equal(review.quote, '😀\r\n');
  passage.structure = { kind: 'contents' };
  await assert.rejects(makeReview(corpus, { ...draft, start: 1, end: 5 }), /contents/);
});

test('restoring a notebook detects changed vocabulary meaning and heading context', async () => {
  function library() {
    const source = vocabularyFixture();
    const passage = source.passages.get('accent');
    source.passages.set('heading', { id: 'heading', workId: 'second', locator: 'heading',
      text: 'Synthetic heading', conceptIds: [], structure: { headingLevel: 1 } });
    passage.structure = { headings: ['heading'], kind: 'verse' };
    return withStudyVocabulary(source);
  }
  const corpus = library();
  const review = await makeReview(corpus, { conceptId: 'vocabulary-moksha', passageId: 'accent',
    start: 0, end: 8, note: 'Synthetic rationale.', checkedOriginal: true });
  const notebook = reviewNotebook(new Map([[reviewKey(review.conceptId, review.passageId), review]]));
  assert.equal((await readReviewNotebook(library(), notebook)).size, 1);
  for (const change of [
    c => { c.concepts.get('vocabulary-moksha').gloss = 'Different meaning'; },
    c => { c.passages.get('heading').text = 'Different heading'; },
    c => { c.passages.get('accent').structure.kind = 'editorial'; }
  ]) {
    const changed = library();
    change(changed);
    await assert.rejects(readReviewNotebook(changed, notebook), /source has changed/);
  }
});


test('notebook export and restored notebook enforce the same record and byte limits', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const review = await makeReview(corpus, { conceptId: 'vocabulary-moksha', passageId: 'accent',
    start: 0, end: 8, note: 'Synthetic rationale.', checkedOriginal: true });
  const reviews = new Map([[reviewKey(review.conceptId, review.passageId), review]]);
  assert.deepEqual([...(await readReviewNotebook(corpus, JSON.parse(serializeReviewNotebook(reviews)))).values()], [review]);
  assert.throws(() => serializeReviewNotebook(new Map(Array.from({ length: REVIEW_LIMIT + 1 }, (_, index) => [index, review]))), /limit/);
  assert.throws(() => serializeReviewNotebook(new Map([[0, { ...review, note: 'x'.repeat(10 * 1024 * 1024) }]])), /10 MiB/);
});


test('two reviewed concept associations never imply a relationship', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const draft = { passageId: 'literal', start: 0, end: 24, note: 'Synthetic rationale.',
    checkedOriginal: true };
  const reviews = new Map();
  for (const conceptId of ['vocabulary-karma-yoga', 'vocabulary-vairagya']) {
    const record = await makeReview(corpus, { ...draft, conceptId });
    reviews.set(reviewKey(conceptId, record.passageId), record);
  }
  assert.deepEqual(reviewedConnections(corpus, reviews, 'vocabulary-karma-yoga'), { incoming: [], outgoing: [] });
  assert.equal(reviewNotebook(reviews).version, 1);
  assert.deepEqual([...(await readReviewNotebook(corpus, reviewNotebook(reviews))).values()], [...reviews.values()]);
});

test('explicit directional relationships coexist with associations and round-trip privately', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const draft = { conceptId: 'vocabulary-karma-yoga', passageId: 'literal', start: 0, end: 24,
    note: 'Synthetic relationship review, not a doctrinal claim.', checkedOriginal: true };
  const association = await makeReview(corpus, draft);
  const relationship = await makeReview(corpus, { ...draft, targetConceptId: 'vocabulary-vairagya',
    relationshipLabel: 'Synthetic directional test' });
  const reviews = new Map([association, relationship].map(record => [
    reviewKey(record.conceptId, record.passageId, record.targetConceptId), record]));
  const notebook = reviewNotebook(reviews);
  assert.equal(notebook.version, 2);
  assert.equal(reviews.size, 2);
  assert.equal(relationship.quote, corpus.passages.get('literal').text.slice(0, 24));
  const restored = await readReviewNotebook(corpus, JSON.parse(serializeReviewNotebook(reviews)));
  assert.deepEqual([...restored.values()], [...reviews.values()]);
  assert.deepEqual(reviewedConnections(corpus, restored, draft.conceptId).outgoing, [relationship]);
  assert.deepEqual(reviewedConnections(corpus, restored, relationship.targetConceptId).incoming, [relationship]);
  assert.deepEqual(reviewedConnections(corpus, restored, draft.conceptId, { workId: 'second' }).outgoing, []);
  assert.equal(corpus.relationships.size, 0);
  assert.deepEqual(corpus.passages.get('literal').conceptIds, []);
  for (const invalid of [
    { ...notebook, version: 1 },
    { ...notebook, reviews: [relationship, relationship] },
    { ...notebook, reviews: [{ ...relationship, relationshipLabel: 'Different label' }] },
    { ...notebook, reviews: [{ ...relationship, targetConceptId: 'vocabulary-moksha' }] },
    { ...notebook, reviews: [{ ...relationship, quote: 'invented evidence' }] },
    { ...notebook, reviews: [{ ...relationship, start: 1, quote: relationship.quote.slice(1) }] },
    { ...notebook, reviews: [{ ...relationship, note: 'Changed rationale' }] }
  ]) await assert.rejects(readReviewNotebook(corpus, invalid));
  const changed = withStudyVocabulary(vocabularyFixture());
  changed.concepts.get('vocabulary-vairagya').gloss = 'Changed meaning';
  await assert.rejects(readReviewNotebook(changed, notebook), /source has changed/);
  for (const extra of [
    { targetConceptId: draft.conceptId, relationshipLabel: 'Self' },
    { targetConceptId: 'missing', relationshipLabel: 'Test' },
    { targetConceptId: 'vocabulary-vairagya', relationshipLabel: ' ' },
    { targetConceptId: 'vocabulary-vairagya' },
    { relationshipLabel: 'No target' },
    { targetConceptId: 'vocabulary-vairagya', relationshipLabel: 'Test', checkedOriginal: false }
  ]) await assert.rejects(makeReview(corpus, { ...draft, ...extra }));
});


test('association-only notebook retains the pre-relationship fingerprint and schema', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const concept = corpus.concepts.get('vocabulary-moksha');
  const passage = corpus.passages.get('accent');
  const work = corpus.works.get(passage.workId);
  // Independent reproduction of the v1 format from the previous reader.
  const legacyBinding = [concept.id, concept.label, concept.gloss, concept.aliases,
    passage.id, passage.workId, passage.locator, passage.text,
    null, null, null, null, [],
    work.title, work.author, work.edition, work.language, work.source, work.sourceType,
    work.rights, work.rightsNotice, null, null, null, null, null, null];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(legacyBinding)));
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const legacy = { conceptId: concept.id, passageId: passage.id, start: 0, end: 8,
    quote: passage.text.slice(0, 8), note: 'Synthetic legacy rationale.', checkedOriginal: true, fingerprint };
  const notebook = { kind: 'crossleaf-private-concept-reviews', version: 1, reviews: [legacy] };
  const restored = await readReviewNotebook(corpus, notebook);
  assert.deepEqual(reviewNotebook(restored), notebook);
});

test('private graph groups repeated neighbours without collapsing evidence or reversing direction', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const conceptId = 'vocabulary-karma-yoga';
  const targetConceptId = 'vocabulary-vairagya';
  const draft = { conceptId, targetConceptId, passageId: 'literal', start: 0, end: 5,
    relationshipLabel: 'Synthetic label', note: 'Synthetic rationale.', checkedOriginal: true };
  const records = await Promise.all([
    makeReview(corpus, draft),
    makeReview(corpus, { ...draft, passageId: 'accent' }),
    makeReview(corpus, { ...draft, conceptId: targetConceptId, targetConceptId: conceptId }),
    makeReview(corpus, { ...draft, targetConceptId: 'vocabulary-moksha' })
  ]);
  const reviews = new Map(records.map(row => [reviewKey(row.conceptId, row.passageId, row.targetConceptId), row]));
  const { incoming, outgoing } = reviewedConnections(corpus, reviews, conceptId);
  assert.equal(outgoing.length, 3);
  assert.equal(incoming.length, 1);
  assert.deepEqual(relationshipNeighbours(outgoing), [
    { from: conceptId, to: targetConceptId, evidenceCount: 2 },
    { from: conceptId, to: 'vocabulary-moksha', evidenceCount: 1 }
  ]);
  assert.deepEqual(relationshipNeighbours(incoming), [{ from: targetConceptId, to: conceptId, evidenceCount: 1 }]);
  assert.equal(reviews.size, 4);
  assert.equal(relationshipNeighbours(reviewedConnections(corpus, reviews, conceptId, { workId: 'second' }).outgoing)[0].evidenceCount, 1);
});


test('atlas has all vocabulary entries, including isolated concepts, with no implied edges', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const overview = atlasOverview(corpus, new Map());
  assert.equal(overview.concepts.length, 14);
  assert.equal(overview.pairs.length, 0);
  assert.equal(overview.associations.get('vocabulary-moksha'), 0);
  assert.equal(new Set(overview.concepts.map(concept => concept.id)).size, 14);
  assert.deepEqual(atlasGuides(overview.pairs, new Map(), 400), []);
});

test('edition comparison separates literal mentions, associations and directional records', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const conceptId = 'vocabulary-karma-yoga';
  const targetConceptId = 'vocabulary-vairagya';
  const draft = { conceptId, passageId: 'literal', start: 0, end: 5, note: 'Synthetic rationale.', checkedOriginal: true };
  const records = await Promise.all([
    makeReview(corpus, { ...draft, passageId: 'metadata' }),
    makeReview(corpus, { ...draft, targetConceptId, relationshipLabel: 'Synthetic relationship' }),
    makeReview(corpus, { ...draft, conceptId: targetConceptId, targetConceptId: conceptId, relationshipLabel: 'Synthetic reverse', passageId: 'accent' })
  ]);
  const reviews = new Map(records.map(row => [reviewKey(row.conceptId, row.passageId, row.targetConceptId), row]));
  const overview = atlasOverview(corpus, reviews);
  assert.equal(overview.associations.get(conceptId), 1);
  assert.equal(overview.pairs.length, 2);
  assert.equal(overview.pairs[0].records[0], records[1]);
  assert.equal(atlasOverview(corpus, reviews, { workId: 'second' }).pairs[0].from, targetConceptId);
  const rows = editionEvidence(corpus, reviews, conceptId);
  assert.deepEqual(rows.map(row => [row.work.id, row.mentions, row.associations, row.relationships]), [
    ['second', 2, 1, 1], ['demo', 1, 0, 1]
  ]);
  assert.equal(editionEvidence(corpus, reviews, conceptId, { includeStructural: true }).find(row => row.work.id === 'demo').mentions, 2);
  assert.equal(corpus.relationships.size, 0);
  assert.equal(editionEvidence(corpus, new Map(), 'vocabulary-abhyasa').length, 0);
});

test('atlas guides use rendered bounds and deduplicate reciprocal directions without losing records', () => {
  const bounds = new Map([
    ['left', { left: 0, right: 180, top: 0, bottom: 80 }],
    ['right', { left: 220, right: 400, top: 90, bottom: 150 }],
    ['lower', { left: 0, right: 180, top: 160, bottom: 220 }]
  ]);
  const pairs = [{ from: 'left', to: 'right' }, { from: 'right', to: 'left' },
    { from: 'left', to: 'lower' }, { from: 'left', to: 'missing' }];
  assert.deepEqual(atlasGuides(pairs, bounds, 400), [
    'M 180 40 C 200 40, 200 120, 220 120',
    'M 180 40 C 200 40, 200 190, 180 190'
  ]);
  assert.equal(pairs.length, 4);
});

test('edition scope distinguishes the open reader from the filtered explorer', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  assert.deepEqual(editionScope(corpus, '', 'demo'), { label: 'All editions', readerOutsideFilter: false });
  assert.equal(editionScope(corpus, 'second', 'demo').readerOutsideFilter, true);
  assert.match(editionScope(corpus, 'second', 'demo').label, /Karma Yoga title only/);
  assert.equal(editionScope(corpus, 'second', 'second').readerOutsideFilter, false);
  assert.equal(editionScope(corpus, 'second', undefined).readerOutsideFilter, false);
});

test('edition comparison includes review-only editions even with zero literal mentions', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const record = await makeReview(corpus, {
    conceptId: 'vocabulary-abhyasa', passageId: 'metadata', start: 0, end: 5,
    note: 'Synthetic review-only example.', checkedOriginal: true
  });
  const reviews = new Map([[reviewKey(record.conceptId, record.passageId), record]]);
  assert.deepEqual(editionEvidence(corpus, reviews, record.conceptId)
    .map(row => [row.work.id, row.mentions, row.associations, row.relationships]), [['second', 0, 1, 0]]);
  const overview = atlasOverview(corpus, reviews, { workId: 'demo' });
  assert.equal(overview.associations.get(record.conceptId), 0);
  assert.equal(overview.concepts.length, corpus.concepts.size);
});

test('parallel reading preserves exact source records across different editions', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const empty = emptyComparison();
  const first = pinPassage(corpus, empty, 0, 'literal');
  const both = pinPassage(corpus, first, 1, 'accent');
  assert.deepEqual(empty, [null, null]);
  assert.deepEqual(first, ['literal', null]);
  assert.deepEqual(both, ['literal', 'accent']);
  const [a, b] = comparisonSources(corpus, both);
  assert.equal(a.passage, corpus.passages.get('literal'));
  assert.equal(b.passage, corpus.passages.get('accent'));
  assert.equal(a.work, corpus.works.get('demo'));
  assert.equal(b.work, corpus.works.get('second'));
  assert.equal(a.passage.text, corpus.passages.get('literal').text);
  assert.equal(corpus.relationships.size, 0);
  assert.deepEqual(a.passage.conceptIds, []);
});

test('comparison replacement and clearing never silently duplicate or reuse missing source IDs', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const both = ['literal', 'accent'];
  assert.throws(() => pinPassage(corpus, both, 0, 'accent'), /already/);
  assert.throws(() => pinPassage(corpus, both, 1, 'missing'), /Unknown/);
  assert.throws(() => pinPassage(corpus, both, 2, 'accent'), /Invalid/);
  const replaced = pinPassage(corpus, both, 0, 'structural');
  assert.equal(comparisonSources(corpus, replaced)[0].passage.role, 'contents');
  assert.deepEqual(clearComparisonSlot(replaced, 1), ['structural', null]);
  assert.throws(() => comparisonSources(corpus, ['missing', null]), /not in/);
  assert.deepEqual(comparisonSources(corpus, emptyComparison()), [null, null]);
});

test('parallel reading retains heading context, source identity and rights without reinterpretation', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const passage = corpus.passages.get('literal');
  const heading = corpus.passages.get('punctuation');
  passage.structure = { headings: [heading.id], kind: 'editorial' };
  passage.source = { url: 'https://example.invalid/synthetic', fileId: 'synthetic-file', member: 'chapter.xhtml', page: 2, block: 3, sha256: 'a'.repeat(64) };
  corpus.works.get(passage.workId).rights = 'restricted';
  const [source] = comparisonSources(corpus, [passage.id, null]);
  assert.deepEqual(source.headings, [heading]);
  assert.equal(source.passage.source, passage.source);
  assert.deepEqual(source.locations, [['File ID', 'synthetic-file'], ['Archive member', 'chapter.xhtml'], ['Page', '2'], ['Block', '3']]);
  assert.equal(source.passage.structure.kind, 'editorial');
  assert.equal(source.work.rights, 'restricted');
  assert.equal(source.passage.text, passage.text);
});

test('comparison rejects malformed selections and displays only recognised scalar source locations', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  for (const slots of [[], ['literal'], ['literal', 'literal'], [undefined, null], [null, null, null], Array(2)]) {
    assert.throws(() => comparisonSources(corpus, slots), /Invalid comparison selection/);
    assert.throws(() => pinPassage(corpus, slots, 0, 'literal'), /Invalid comparison selection/);
    assert.throws(() => clearComparisonSlot(slots, 1), /Invalid comparison selection/);
  }
  const passage = corpus.passages.get('literal');
  passage.source = { fileId: { toString: 'not callable' }, member: ['unexpected'], page: -1, block: 0 };
  assert.deepEqual(comparisonSources(corpus, ['literal', null])[0].locations, []);
  passage.structure = { headings: ['missing'] };
  assert.throws(() => comparisonSources(corpus, ['literal', null]), /heading context/);
});

test('slot labels reflect current pins after replacement and removal without copying claims', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const slots = pinPassage(corpus, emptyComparison(), 1, 'accent');
  assert.equal(comparisonSlotLabel(corpus, slots, 0), 'A: Empty');
  assert.match(comparisonSlotLabel(corpus, slots, 1), /^B: Karma Yoga title only · seven$/);
  assert.equal(comparisonSlotLabel(corpus, clearComparisonSlot(slots, 1), 1), 'B: Empty');
  assert.match(comparisonSlotLabel(corpus, pinPassage(corpus, slots, 1, 'joined'), 1), / · six$/);
});


test('editorial journeys resolve vocabulary IDs without introducing corpus claims', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const journeys = studyJourneys(corpus);
  assert.equal(journeys.length, 3);
  for (const journey of journeys) {
    assert.equal(journey.steps.length, 4);
    assert.equal(new Set(journey.steps.map(step => step.conceptId)).size, 4);
    for (const step of journey.steps) {
      assert(corpus.concepts.has(step.conceptId));
      assert(step.prompt.length > 0);
    }
  }
  assert.equal(corpus.relationships.size, 0);
  assert.deepEqual(studyJourneys(validateCorpus(copy())), []);
  assert.notEqual(studyJourneys(corpus)[0].steps, journeys[0].steps);
});

test('journey progress is explicit, reversible, and scoped to a journey', () => {
  const [journey] = studyJourneys(withStudyVocabulary(vocabularyFixture()));
  const initial = new Set();
  const read = setStepRead(journey, initial, 2, true);
  assert.deepEqual([...initial], []);
  assert.deepEqual([...read], [2]);
  assert.deepEqual([...setStepRead(journey, read, 2, true)], [2]);
  assert.deepEqual([...setStepRead(journey, read, 2, false)], []);
  assert.throws(() => setStepRead(journey, read, -1, true), /Unknown/);
  assert.throws(() => setStepRead(journey, read, journey.steps.length, true), /Unknown/);
});

test('journey evidence respects edition scope and separates explicit reviews from literal candidates', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const conceptId = 'vocabulary-karma-yoga';
  const association = await makeReview(corpus, { conceptId, passageId: 'metadata', start: 0, end: 5,
    note: 'Synthetic review-only example.', checkedOriginal: true });
  const relationship = await makeReview(corpus, { conceptId: 'vocabulary-vairagya', targetConceptId: conceptId,
    passageId: 'literal', start: 0, end: 5, relationshipLabel: 'Synthetic direction', note: 'Synthetic rationale.', checkedOriginal: true });
  const reviews = new Map([association, relationship].map(record => [reviewKey(record.conceptId, record.passageId, record.targetConceptId), record]));
  const all = journeyEvidence(corpus, reviews, conceptId);
  assert.deepEqual(all.mentions.map(match => match.passage.id), ['literal', 'indic', 'joined']);
  assert.deepEqual(all.associations, [association]);
  assert.deepEqual(all.relationships, [relationship]);
  const scoped = journeyEvidence(corpus, reviews, conceptId, { workId: 'second' });
  assert.deepEqual(scoped.mentions.map(match => match.passage.id), ['indic', 'joined']);
  assert.deepEqual(scoped.associations, [association]);
  assert.deepEqual(scoped.relationships, []);
  assert.deepEqual(journeyEvidence(corpus, reviews, 'vocabulary-atman'), { mentions: [], associations: [], relationships: [] });
  const source = withStudyVocabulary(vocabularyFixture());
  source.passages.get('literal').structure = { kind: 'contents' };
  assert(!journeyEvidence(source, new Map(), conceptId).mentions.some(match => match.passage.id === 'literal'));
});

test('journey question defaults a new review without overriding an opened review', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  assert.equal(journeyConcept(corpus, 'practice', 1), 'vocabulary-vairagya');
  assert.equal(journeyConcept(corpus, 'practice', 10), undefined);
  assert.equal(reviewConceptDefault(corpus, { journeyId: 'practice', journeyStep: 1 }), 'vocabulary-vairagya');
  assert.equal(reviewConceptDefault(corpus, { journeyId: 'practice', journeyStep: 1,
    openedReview: { conceptId: 'vocabulary-karma' } }), 'vocabulary-karma');
  assert.equal(reviewConceptDefault(corpus, { selection: 'vocabulary-moksha' }), 'vocabulary-moksha');
  assert.equal(reviewConceptDefault(corpus, { selection: 'missing' }), '');
});

test('journey preview labels preserve the direction of an explicit claim', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  assert.equal(journeyEvidenceLabel(corpus, { conceptId: 'vocabulary-karma' }), 'Local association: Karma');
  assert.equal(journeyEvidenceLabel(corpus, { conceptId: 'vocabulary-karma', targetConceptId: 'vocabulary-moksha',
    relationshipLabel: 'Synthetic relationship' }), 'Karma → Synthetic relationship → Mokṣa');
  assert.equal(journeyEvidenceLabel(corpus, { passage: corpus.passages.get('literal') }), 'Unreviewed terminology match');
});

test('journeys resume their own last visited step without creating read marks', () => {
  const [practice, action] = studyJourneys(withStudyVocabulary(vocabularyFixture()));
  const positions = new Map([[practice.id, 2]]);
  assert.equal(resumeJourneyStep(practice, positions), 2);
  assert.equal(resumeJourneyStep(action, positions), 0);
  for (const invalid of [-1, 4, 1.5, '2']) {
    assert.equal(resumeJourneyStep(practice, new Map([[practice.id, invalid]])), 0);
  }
  assert.equal(positions.size, 1);
  assert.throws(() => setStepRead(practice, new Set(), 0, 'false'), /boolean/);
});


test('inquiry terms retain negation and recognise whole Unicode words', () => {
  assert.deepEqual(questionTerms('What is Vairāgya and what is not Vairāgya?'), ['vairagya', 'not']);
  assert.deepEqual(questionTerms('What is कर्म\u200dयोग?'), ['कर्मयोग']);
  assert.deepEqual(questionTerms('What is it?'), []);
  assert.throws(() => questionTerms('x'.repeat(301)), /300/);
  assert.throws(() => questionTerms(Array.from({ length: 25 }, (_, i) => 'word' + i).join(' ')), /24/);
});

test('inquiry recognises the longest vocabulary phrase and explicitly labels gloss expansion', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  assert.deepEqual(inquiryConcepts(corpus, 'What is Karma–Yoga?').map(row => row.concept.id), ['vocabulary-karma-yoga']);
  assert.deepEqual(inquiryConcepts(corpus, 'Karma Yoga and Karma').map(row => row.concept.id), ['vocabulary-karma-yoga', 'vocabulary-karma']);
  assert.equal(inquiryConcepts(corpus, 'What is dispassion?')[0].via, 'editorial gloss');
  assert.deepEqual(inquiryConcepts(corpus, 'Karmayogam'), []);
});

test('inquiry ranks passage text matches and preserves exact spans', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const result = retrieveInquiry(corpus, new Map(), 'What is Karma Yoga?');
  assert.equal(result.status, 'candidates');
  assert.equal(result.fullMatches, 2);
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['literal', 'punctuation']);
  assert.deepEqual(result.expanded.map(row => row.passage.id), ['literal', 'indic', 'joined']);
  for (const row of [...result.lexical, ...result.expanded]) {
    assert.equal(row.passage.text.slice(row.start, row.end), row.quote);
    assert.notEqual(row.passage.id, 'metadata');
    assert.notEqual(row.passage.id, 'structural');
  }
  const scoped = retrieveInquiry(corpus, new Map(), 'Karma Yoga', { workId: 'second' });
  assert.equal(scoped.lexicalCount, 0);
  assert.deepEqual(scoped.expanded.map(row => row.passage.id), ['indic', 'joined']);
  assert.equal(scoped.scanned, 4);
  assert.equal(corpus.relationships.size, 0);
});

test('inquiry ranks an exact vocabulary topic and nearby context ahead of scattered words', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  corpus.passages.clear();
  const passages = [
    ['scattered', 'This invented note mentions karma and a chapter called yoga. It contains fruit, action and never.'],
    ['distant', 'Karma Yoga. ' + 'A row of unrelated test labels. '.repeat(10) + 'Fruit and action.'],
    ['nearby', 'Karma–Yoga appears beside fruit and action in this invented test note.'],
    ['other-edition', 'Karma Yoga appears beside fruit and action in another test edition.']
  ];
  for (const [id, text] of passages) {
    corpus.passages.set(id, { id, workId: id === 'other-edition' ? 'second' : 'demo', locator: id, text, conceptIds: [] });
  }
  const result = retrieveInquiry(corpus, new Map(), 'Does Karma Yoga never mention fruit and action?', { workId: 'demo' });
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['nearby', 'distant', 'scattered']);
  assert.deepEqual(result.expanded.map(row => row.passage.id), ['nearby', 'distant']);
  assert.deepEqual(result.lexical.find(row => row.passage.id === 'scattered').matchedTerms,
    ['karma', 'yoga', 'never', 'fruit', 'action']);
  assert.equal(result.expanded[0].quote, 'Karma–Yoga');
  assert.equal(result.lexicalCount, 3);
  assert.equal(result.expansionCount, 2);
});

test('literal gloss phrases guide text ranking without becoming vocabulary expansion evidence', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  corpus.passages.clear();
  for (const [id, text] of [
    ['separate', 'Sustained examples illustrate general practice and a steady rhythm.'],
    ['phrase', 'Sustained practice appears as a label in these notes.']
  ]) corpus.passages.set(id, { id, workId: 'demo', locator: id, text, conceptIds: [] });
  const result = retrieveInquiry(corpus, new Map(), 'What about sustained practice and a steady rhythm?');
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['phrase', 'separate']);
  assert.equal(result.expansionCount, 0);
});

test('inquiry weights less common content terms and keeps negation out of ranking', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  corpus.passages.clear();
  for (const [id, text] of [
    ['common', 'Common label.'], ['negation', 'Common is never a new label.'], ['rare', 'Unusual marker.']
  ]) corpus.passages.set(id, { id, workId: 'demo', locator: id, text, conceptIds: [] });
  const result = retrieveInquiry(corpus, new Map(), 'common never unusual');
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['rare', 'common', 'negation']);
  assert.deepEqual(result.lexical.at(-1).matchedTerms, ['common', 'never']);
});

test('inquiry prefers body text over an equally ranked heading and preserves body order', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  corpus.passages.clear();
  for (const id of ['heading', 'first', 'second']) {
    const structure = id === 'heading' ? { headingLevel: 2 } : {};
    corpus.passages.set(id, { id, workId: 'demo', locator: id, text: 'Vairāgya', conceptIds: [], structure });
  }
  const result = retrieveInquiry(corpus, new Map(), 'vairagya');
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['first', 'second', 'heading']);
  assert.deepEqual(result.expanded.map(row => row.passage.id), ['first', 'second', 'heading']);
  assert.equal(result.fullMatches, 3);
});

test('inquiry abstains with no terms or matches and keeps private reviews separate', async () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  assert.equal(retrieveInquiry(corpus, new Map(), 'What is it?').status, 'no-terms');
  assert.equal(retrieveInquiry(corpus, new Map(), 'What is it?').scanned, 0);
  assert.equal(retrieveInquiry(corpus, new Map(), 'unknownword').status, 'no-matches');
  const record = await makeReview(corpus, { conceptId: 'vocabulary-vairagya', passageId: 'metadata',
    start: 0, end: 5, note: 'Synthetic review.', checkedOriginal: true });
  const reviews = new Map([[reviewKey(record.conceptId, record.passageId), record]]);
  const result = retrieveInquiry(corpus, reviews, 'dispassion');
  assert.equal(result.lexicalCount, 0);
  assert.deepEqual(result.expanded.map(row => row.passage.id), ['literal', 'accent']);
  assert.deepEqual(result.localReviews, [record]);
  assert.equal(retrieveInquiry(corpus, reviews, 'dispassion', { workId: 'demo' }).reviewCount, 0);
  assert.equal(retrieveInquiry(validateCorpus(copy()), new Map(), 'vairagya').concepts.length, 0);
});

test('inquiry reports total counts separately from bounded results and excludes explicit contents', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  for (let i = 0; i < INQUIRY_RESULT_LIMIT + 5; i++) {
    corpus.passages.set('extra' + i, { id: 'extra' + i, workId: 'demo', locator: 'Synthetic ' + i, text: 'Moksha', conceptIds: [] });
  }
  corpus.passages.get('accent').structure = { kind: 'contents' };
  const result = retrieveInquiry(corpus, new Map(), 'Moksha');
  assert.equal(result.lexicalCount, INQUIRY_RESULT_LIMIT + 5);
  assert.equal(result.lexical.length, INQUIRY_RESULT_LIMIT);
  assert.equal(result.expansionCount, INQUIRY_RESULT_LIMIT + 5);
  assert.equal(result.expanded.length, INQUIRY_RESULT_LIMIT);
});

test('negation-only passages cannot become inquiry candidates for an unrelated subject', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const empty = retrieveInquiry(corpus, new Map(), 'not');
  assert.equal(empty.status, 'no-terms');
  assert.equal(empty.scanned, 0);
  assert.deepEqual(empty.terms, ['not']);
  assert.equal(retrieveInquiry(corpus, new Map(), 'not unknownword').status, 'no-matches');
  const result = retrieveInquiry(corpus, new Map(), 'no relevant');
  assert.deepEqual(result.lexical.map(row => row.passage.id), ['metadata']);
  assert.deepEqual(result.lexical[0].matchedTerms, ['no', 'relevant']);
  assert.equal(result.lexical[0].quote, 'relevant');
});

test('multi-concept expansion keeps an exact independent span for each concept and prioritises coverage', () => {
  const corpus = withStudyVocabulary(vocabularyFixture());
  const result = retrieveInquiry(corpus, new Map(), 'Vairagya and Karma Yoga');
  assert.equal(result.expanded[0].passage.id, 'literal');
  assert.deepEqual(result.expanded[0].conceptIds, ['vocabulary-vairagya', 'vocabulary-karma-yoga']);
  for (const row of result.expanded) {
    assert.equal(row.spans.length, row.conceptIds.length);
    for (const span of row.spans) assert.equal(row.passage.text.slice(span.start, span.end), span.quote);
    assert.equal(row.quote, row.spans[0].quote);
  }
  assert.equal(result.expansionCount, 4);
});

test('inquiry drafts distinguish edited questions from submitted results', () => {
  assert.equal(inquiryDraftStatus('Karma', undefined), '');
  assert.equal(inquiryDraftStatus(' Karma ', 'Karma'), '');
  assert.match(inquiryDraftStatus('Moksha', 'Karma'), /last submitted/);
  assert.match(inquiryDraftStatus('', 'Karma'), /last submitted/);
});

test('inquiry previews truncate at Unicode code point boundaries without altering source spans', () => {
  const before = '😀'.repeat(60);
  const quote = '𐐀'.repeat(161);
  const after = '😀'.repeat(95);
  const passage = { text: before + quote + after };
  const span = { start: before.length, end: before.length + quote.length, quote };
  assert.deepEqual(inquiryPreview(passage, span), {
    before: '…' + '😀'.repeat(55), quote: '𐐀'.repeat(160), after: '…'
  });
  assert.equal(passage.text.slice(span.start, span.end), quote);
  const short = { start: before.length, end: before.length + 2, quote: '𐐀' };
  assert.equal(inquiryPreview(passage, short).after, '𐐀'.repeat(90) + '…');
});
