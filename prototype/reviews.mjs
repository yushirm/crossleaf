// Private, user-reviewed associations and explicit relationships; never alter source packs or infer edges.
import { structuralRole } from './core.mjs';

export const REVIEW_LIMIT = 500;
export const REVIEW_FILE_LIMIT = 10 * 1024 * 1024;
const kind = 'crossleaf-private-concept-reviews';
const require = (condition, message) => { if (!condition) throw new Error(message); };
export const reviewKey = (conceptId, passageId, targetConceptId) =>
  JSON.stringify(targetConceptId === undefined ? [conceptId, passageId] : [conceptId, passageId, targetConceptId]);

// Textareas normalise CRLF and CR to LF. Translate their UTF-16 selections
// back to original offsets, preserving repeated quotes and Unicode.
export function sourceSelection(text, start, end) {
  const display = text.replace(/\r\n?/g, '\n');
  require(Number.isInteger(start) && Number.isInteger(end) && start >= 0 &&
    end > start && end <= display.length, 'Select a supporting span in the source text.');
  function originalOffset(offset) {
    for (const match of text.matchAll(/\r\n/g)) {
      if (match.index >= offset) break;
      offset++;
    }
    return offset;
  }
  return { start: originalOffset(start), end: originalOffset(end) };
}

export function isReviewablePassage(passage) {
  return Boolean(passage && !structuralRole(passage));
}

function validBoundary(text, offset) {
  if (offset === 0 || offset === text.length) return true;
  // Never store half of a line ending or a supplementary Unicode character.
  return !(text[offset - 1] === '\r' && text[offset] === '\n') &&
    !(/[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset]));
}

async function sourceFingerprint(corpus, passage, conceptId) {
  const work = corpus.works.get(passage.workId);
  const source = passage.source;
  const concept = corpus.concepts.get(conceptId);
  const structure = passage.structure;
  const headings = (structure?.headings ?? []).map(id => {
    const heading = corpus.passages.get(id);
    return [id, heading.text, heading.locator, heading.structure.headingLevel];
  });
  // Bind the review to the concept meaning, full passage, edition and known structural context.
  const binding = [concept.id, concept.label, concept.gloss, concept.aliases,
    passage.id, passage.workId, passage.locator, passage.text,
    structure?.headingLevel, structure?.kind, structure?.element, structure?.lines, headings,
    work.title, work.author, work.edition, work.language, work.source, work.sourceType,
    work.rights, work.rightsNotice, source?.fileId, source?.sha256, source?.url,
    source?.member, source?.page, source?.block];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(binding)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function makeReview(corpus, { conceptId, passageId, start, end, note, checkedOriginal, targetConceptId, relationshipLabel }) {
  require(corpus.studyVocabulary && corpus.concepts.has(conceptId), 'Choose a study vocabulary entry.');
  const relationship = targetConceptId !== undefined || relationshipLabel !== undefined;
  if (relationship) {
    require(typeof targetConceptId === 'string' && corpus.concepts.has(targetConceptId) && targetConceptId !== conceptId,
      'Choose a different target concept.');
    require(typeof relationshipLabel === 'string' && relationshipLabel.trim().length > 0 && relationshipLabel.trim().length <= 120,
      'Describe the direction and meaning of the relationship (1–120 characters).');
  }
  const passage = corpus.passages.get(passageId);
  require(isReviewablePassage(passage), 'Review requires an existing passage that is not labelled publication matter or contents.');
  require(checkedOriginal === true, 'Confirm that you checked the publisher original.');
  require(typeof note === 'string' && note.trim().length > 0 && note.trim().length <= 1000,
    'Enter a review rationale of 1–1000 characters.');
  require(Number.isInteger(start) && Number.isInteger(end) && start >= 0 &&
    end > start && end <= passage.text.length && end - start <= 2000 &&
    passage.text.slice(start, end).trim(), 'Select a nonempty source span of up to 2000 characters.');
  require(validBoundary(passage.text, start) && validBoundary(passage.text, end),
    'Selection splits a Unicode character or line ending. Select the complete text.');
  const fingerprint = await sourceFingerprint(corpus, passage, conceptId);
  const record = { conceptId, passageId, start, end, quote: passage.text.slice(start, end),
    note: note.trim(), checkedOriginal: true, fingerprint };
  if (!relationship) return record;
  // Retain version-1 association fingerprints exactly. Relationships bind both
  // concept entries, the exact selected evidence and the stated rationale to the source.
  const targetFingerprint = await sourceFingerprint(corpus, passage, targetConceptId);
  const label = relationshipLabel.trim();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
    JSON.stringify(['relationship-v2', fingerprint, targetFingerprint, label,
      record.start, record.end, record.quote, record.note, record.checkedOriginal])));
  return { ...record, targetConceptId, relationshipLabel: label,
    fingerprint: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') };
}

export function reviewNotebook(reviews) {
  require(reviews.size <= REVIEW_LIMIT, 'Review notebook limit reached.');
  const records = [...reviews.values()];
  return { kind, version: records.some(row => row.targetConceptId !== undefined) ? 2 : 1, reviews: records };
}

export function serializeReviewNotebook(reviews) {
  const json = JSON.stringify(reviewNotebook(reviews), null, 2);
  require(new TextEncoder().encode(json).byteLength <= REVIEW_FILE_LIMIT, 'Notebook exceeds 10 MiB. Export existing reviews before starting another notebook.');
  return json;
}

export async function readReviewNotebook(corpus, input) {
  require(corpus.studyVocabulary, 'Open a source-only library first.');
  require(input?.kind === kind && [1, 2].includes(input.version) && Array.isArray(input.reviews) &&
    input.reviews.length <= REVIEW_LIMIT, 'Invalid private review notebook.');
  const validated = new Map();
  for (const row of input.reviews) {
    require(row && typeof row === 'object', 'Invalid review record.');
    require(input.version !== 1 || (!Object.hasOwn(row, 'targetConceptId') && !Object.hasOwn(row, 'relationshipLabel')),
      'Relationship records require a version-2 notebook.');
    const review = await makeReview(corpus, row);
    require(review.quote === row.quote && review.fingerprint === row.fingerprint,
      'Review source has changed or its evidence or vocabulary no longer matches. Open the matching edition and review again.');
    const key = reviewKey(review.conceptId, review.passageId, review.targetConceptId);
    require(!validated.has(key), 'Duplicate concept and passage review.');
    validated.set(key, review);
  }
  serializeReviewNotebook(validated);
  return validated;
}

// A map contains only explicitly saved relationship records, never co-occurrence
// or a pair of individually reviewed associations.
export function reviewedConnections(corpus, reviews, conceptId, { workId = '' } = {}) {
  const incoming = [], outgoing = [];
  for (const review of reviews.values()) {
    if (review.targetConceptId === undefined) continue;
    const passage = corpus.passages.get(review.passageId);
    if (!passage || (workId && passage.workId !== workId)) continue;
    if (review.conceptId === conceptId) outgoing.push(review);
    if (review.targetConceptId === conceptId) incoming.push(review);
  }
  return { incoming, outgoing };
}

/** Group only the map's neighbours; the evidence list retains every record. */
export function relationshipNeighbours(records) {
  const pairs = new Map();
  for (const record of records) {
    const key = JSON.stringify([record.conceptId, record.targetConceptId]);
    const neighbour = pairs.get(key);
    if (neighbour) neighbour.evidenceCount++;
    else pairs.set(key, { from: record.conceptId, to: record.targetConceptId, evidenceCount: 1 });
  }
  return [...pairs.values()];
}
