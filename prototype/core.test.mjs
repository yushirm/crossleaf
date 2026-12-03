import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateCorpus, searchCorpus, conceptContext, evidenceParts } from './core.mjs';

const fixture = JSON.parse(await readFile(new URL('./demo.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(fixture);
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
