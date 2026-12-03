// Private, user-reviewed concept associations; never alter source packs or infer edges.
export const REVIEW_LIMIT = 500;
export const REVIEW_FILE_LIMIT = 10 * 1024 * 1024;
const kind = 'crossleaf-private-concept-reviews';
const require = (condition, message) => { if (!condition) throw new Error(message); };
export const reviewKey = (conceptId, passageId) => JSON.stringify([conceptId, passageId]);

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

async function sourceFingerprint(corpus, passage) {
  const work = corpus.works.get(passage.workId);
  const source = passage.source;
  // Include the entire passage and source identity, not just the selected quote.
  const binding = [passage.id, passage.workId, passage.locator, passage.text,
    work.title, work.author, work.edition, work.language, work.source, work.sourceType,
    work.rights, work.rightsNotice, source?.fileId, source?.sha256, source?.url,
    source?.member, source?.page, source?.block];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(binding)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function makeReview(corpus, { conceptId, passageId, start, end, note, checkedOriginal }) {
  require(corpus.studyVocabulary && corpus.concepts.has(conceptId), 'Choose a study vocabulary entry.');
  const passage = corpus.passages.get(passageId);
  require(passage && !passage.role, 'Review requires an existing non-structural passage.');
  require(checkedOriginal === true, 'Confirm that you checked the publisher original.');
  require(typeof note === 'string' && note.trim().length > 0 && note.trim().length <= 1000,
    'Enter a review rationale of 1–1000 characters.');
  require(Number.isInteger(start) && Number.isInteger(end) && start >= 0 &&
    end > start && end <= passage.text.length && end - start <= 2000 &&
    passage.text.slice(start, end).trim(), 'Select a nonempty source span of up to 2000 characters.');
  return { conceptId, passageId, start, end, quote: passage.text.slice(start, end),
    note: note.trim(), checkedOriginal: true, fingerprint: await sourceFingerprint(corpus, passage) };
}

export function reviewNotebook(reviews) {
  require(reviews.size <= REVIEW_LIMIT, 'Review notebook limit reached.');
  return { kind, version: 1, reviews: [...reviews.values()] };
}

export async function readReviewNotebook(corpus, input) {
  require(corpus.studyVocabulary, 'Open a source-only library first.');
  require(input?.kind === kind && input.version === 1 && Array.isArray(input.reviews) &&
    input.reviews.length <= REVIEW_LIMIT, 'Invalid private review notebook.');
  const validated = new Map();
  for (const row of input.reviews) {
    require(row && typeof row === 'object', 'Invalid review record.');
    const review = await makeReview(corpus, row);
    require(review.quote === row.quote && review.fingerprint === row.fingerprint,
      'Review source has changed or its evidence does not match. Open the matching edition and review again.');
    const key = reviewKey(review.conceptId, review.passageId);
    require(!validated.has(key), 'Duplicate concept and passage review.');
    validated.set(key, review);
  }
  return validated;
}
