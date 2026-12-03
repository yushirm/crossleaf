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

// One row per edition, in corpus order on ties. Counts are passage/record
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

// Stable, generous two-column catalogue layout with a separate rail for
// relationship strokes. Direction is explicit in the textual edge list.
// Native buttons overlay the SVG so keyboard interaction stays standard.
export function atlasLayout(concepts) {
  const width = 680;
  const columns = 2;
  const rowHeight = 88;
  const height = Math.max(120, Math.ceil(concepts.length / columns) * rowHeight + 36);
  const nodes = concepts.map((concept, index) => ({
    id: concept.id, x: index % columns ? 512 : 168,
    y: 62 + Math.floor(index / columns) * rowHeight
  }));
  return { width, height, nodes };
}
