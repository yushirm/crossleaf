import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { validateCorpus } from '../core.mjs';
import { retrieveInquiry, INQUIRY_RESULT_LIMIT } from '../inquiry.mjs';
import { withStudyVocabulary } from '../vocabulary.mjs';
import { passage, sourceOnly, work } from './synthetic.mjs';

const editionCount = 48;
const passageCount = 46_757;
const editions = Array.from({ length: editionCount }, (_, index) => work(index,
  `Synthetic volume ${index + 1}${index === 0 ? ' titleonlymarker' : ''}`));
const sentences = [
  'A folded paper sample lay beside a brass ruler on the workbench.',
  'The card carried an inventory number and a small blue square.',
  'Rain dimmed the windows while the collection was sorted into trays.',
  'An earlier draft described the position of a drawer and its handle.',
  'The ledger listed the colours in the order the samples were received.',
  'Several pages record ordinary observations about shape, size and material.',
  'A small lamp cast a shadow across the border of the printed grid.',
  'A pencilled instruction in the sample asked for the columns to be counted.',
  'The next entry begins with a date and ends with an inventory code.',
  'The testing notes include the labels रंग and 書 beside an image marker 🪷.',
  'A loose cover was placed in a separate box marked for later inspection.'
];
const passages = Array.from({ length: passageCount }, (_, index) => {
  const edition = editions[Math.floor(index * editionCount / passageCount)];
  const sentenceCount = 2 + index % 8;
  const text = Array.from({ length: sentenceCount }, (_, sentence) =>
    sentences[(index * 7 + sentence * 3) % sentences.length]).join(' ');
  const annotation = [];
  if (index % 313 === 0) annotation.push('The test label reads vairāgya.');
  if (index % 97 === 0) annotation.push('The test label reads abhyāsa.');
  if (index === 101 || index === 202) annotation.push('The bluestamp appears beside the waystone.');
  if (index === 303) annotation.push('The bluestamp is visible.');
  if (index === 404) annotation.push('The bluestampish label is a near match.');
  if (index === 505) annotation.push('A negative example does not state a conclusion.');
  const structure = index % 1013 === 0 ? { structure: { kind: 'contents' } } : {};
  if (index === 0) annotation.push('The contentsonlymarker is confined to this entry.');
  return passage(edition, `bench-${index}`, [text, ...annotation].join(' '), structure);
});
const fixture = sourceOnly(editions, passages);
const newCorpus = () => withStudyVocabulary(validateCorpus(fixture));
const cases = [
  { name: 'ranked and tied', question: 'Where are the bluestamp and waystone?', check(result) {
    assert.equal(result.status, 'candidates');
    assert.equal(result.fullMatches, 2);
    assert.equal(result.lexicalCount, 3);
    assert.deepEqual(result.lexical.map(item => item.passage.id), ['bench-101', 'bench-202', 'bench-303']);
  } },
  { name: 'edition scope', question: 'bluestamp', edition: editions[1].id, check(result) {
    assert.equal(result.status, 'no-matches');
    assert.equal(result.lexicalCount, 0);
    assert.ok(result.scanned > 900 && result.scanned < 1000);
  } },
  { name: 'gloss, cap and exact offsets', question: 'What is dispassion?', check(result) {
    assert.equal(result.lexicalCount, 0);
    assert.equal(result.expansionCount, 149);
    assert.equal(result.expanded.length, INQUIRY_RESULT_LIMIT);
    const first = result.expanded[0];
    assert.equal(first.passage.id, 'bench-313');
    assert.equal(first.quote, 'vairāgya');
    assert.equal(first.passage.text.slice(first.start, first.end), first.quote);
  } },
  { name: 'multiple concept spans', question: 'Vairāgya and Abhyāsa', check(result) {
    const first = result.expanded[0];
    assert.equal(first.passage.id, 'bench-30361');
    assert.deepEqual(first.spans.map(({ start, end }) => first.passage.text.slice(start, end)), ['vairāgya', 'abhyāsa']);
    assert.equal(result.reviewCount, 0);
  } },
  ...['titleonlymarker', 'contentsonlymarker', 'not missingword'].map(question => ({
    name: question, question, check(result) {
      assert.equal(result.status, 'no-matches');
      assert.equal(result.lexicalCount, 0);
    }
  })),
  { name: 'empty after normalization', question: 'What is it?', check(result) {
    assert.equal(result.status, 'no-terms');
    assert.equal(result.scanned, 0);
  } }
];

const reviews = new Map();
function measure(corpus, scenario) {
  const start = performance.now();
  const result = retrieveInquiry(corpus, reviews, scenario.question, { workId: scenario.edition });
  const elapsed = performance.now() - start;
  scenario.check(result);
  return elapsed;
}

function percentile(values, fraction) {
  return values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1].toFixed(1);
}

const warmCorpus = newCorpus();
console.log(`Synthetic retrieval in Node ${process.versions.node} (${process.platform}/${process.arch})`);
console.log(`${editionCount} editions, ${passageCount.toLocaleString('en-US')} passages, ${(Buffer.byteLength(JSON.stringify(fixture)) / 2 ** 20).toFixed(1)} MiB serialized`);
console.log('One fresh-corpus retrieval and 20 warm retrievals per case. Milliseconds, excluding fixture creation, validation and rendering.');
const summary = [];
for (const scenario of cases) {
  const cold = measure(newCorpus(), scenario);
  measure(warmCorpus, scenario);
  const warm = Array.from({ length: 20 }, () => measure(warmCorpus, scenario));
  summary.push({ case: scenario.name, cold: cold.toFixed(1), warmP50: percentile(warm, 0.5), warmP95: percentile(warm, 0.95) });
}
console.table(summary);
console.log(`${cases.length} synthetic result oracles passed on every timed run. No real-library latency or relevance measured.`);
