// Atlas projections are read-only. No counts or shared vocabulary generate edges.
import { vocabularyMentions } from './vocabulary.mjs';

export function atlasOverview(corpus, reviews, { workId = '' } = {}) {
  const concepts = [...corpus.concepts.values()];
  const pairs = new Map();
  const associations = new Map(concepts.map(concept => [concept.id, 0]));
  for (const record of reviews.values()) {
    const passage = corpus.passages.get(record.passageId);
    if (!passage || (workId && passage.workId !== workId)) continue;
    if (!corpus.concepts.has(record.conceptId)) continue;
    if (record.targetConceptId === undefined) {
      associations.set(record.conceptId, associations.get(record.conceptId) + 1);
      continue;
    }
    if (!corpus.concepts.has(record.targetConceptId) || record.targetConceptId === record.conceptId) continue;
    const key = JSON.stringify([record.conceptId, record.targetConceptId]);
    if (!pairs.has(key)) pairs.set(key, { from: record.conceptId, to: record.targetConceptId, records: [] });
    pairs.get(key).records.push(record);
  }
  return { concepts, associations, pairs: [...pairs.values()] };
}

// One row per edition, with deterministic title and ID tie-breaks. Counts are passage/record
// counts, not independent authorities, frequency of teachings or semantic ranks.
export function editionEvidence(corpus, reviews, conceptId, { includeStructural = false } = {}) {
  const rows = new Map([...corpus.works.values()].map(work => [work.id, {
    work, mentions: 0, associations: 0, relationships: 0
  }]));
  for (const { passage } of vocabularyMentions(corpus, conceptId, { includeStructural })) {
    rows.get(passage.workId).mentions++;
  }
  for (const record of reviews.values()) {
    if (record.conceptId !== conceptId && record.targetConceptId !== conceptId) continue;
    const passage = corpus.passages.get(record.passageId);
    const row = rows.get(passage?.workId);
    if (!row) continue;
    if (record.targetConceptId === undefined) row.associations++;
    else row.relationships++;
  }
  return [...rows.values()].filter(row => row.mentions || row.associations || row.relationships)
    .sort((a, b) => b.mentions - a.mentions || a.work.title.localeCompare(b.work.title) || a.work.id.localeCompare(b.work.id));
}

// Draw one undirected guide per unordered pair using actual button bounds.
// All directional claims remain separate in the evidence list.
export function atlasGuides(pairs, bounds, width) {
  const seen = new Set();
  const paths = [];
  const rail = width / 2;
  for (const pair of pairs) {
    const key = JSON.stringify([pair.from, pair.to].sort());
    if (seen.has(key) || pair.from === pair.to) continue;
    const from = bounds.get(pair.from), to = bounds.get(pair.to);
    if (!from || !to) continue;
    seen.add(key);
    const anchor = rect => ({
      x: (rect.left + rect.right) / 2 < rail ? rect.right : rect.left,
      y: (rect.top + rect.bottom) / 2
    });
    const start = anchor(from), end = anchor(to);
    paths.push('M ' + start.x + ' ' + start.y +
      ' C ' + rail + ' ' + start.y + ', ' + rail + ' ' + end.y + ', ' + end.x + ' ' + end.y);
  }
  return paths;
}

export function editionScope(corpus, workId, readerWorkId) {
  const work = corpus.works.get(workId);
  const readerWork = corpus.works.get(readerWorkId);
  return {
    label: work ? work.title + ' · ' + work.edition + ' · ' + work.id.slice(-8) : 'All editions',
    readerOutsideFilter: Boolean(work && readerWork && work.id !== readerWork.id)
  };
}
