// Local retrieval only. Search candidates and saved assessments do not answer a question.
import { normaliseVocabulary } from './core.mjs';
import { vocabularyMentions, wordSpans } from './vocabulary.mjs';
import { isReviewablePassage } from './reviews.mjs';

export const QUESTION_LIMIT = 300;
export const TERM_LIMIT = 24;
export const INQUIRY_RESULT_LIMIT = 40;

// Small, explicit English question-word list; keep negation and other content words.
// No stemming, translation or semantic interpretation is attempted.
const questionWords = new Set('a an the what which who whose when where why how is are was were be been being do does did of to in on at for from by with and or as about this that these those it its can could would should i you we he she they me us them my your our their say says said tell explain describe'.split(' '));

// Negation alone is not a useful subject to retrieve. Keep it in the displayed
// terms and coverage counts, but require a content word for lexical candidates.
const negationWords = new Set(['not', 'no', 'never', 'nor', 'neither']);

export function questionTerms(question) {
  if (typeof question !== 'string' || question.length > QUESTION_LIMIT) throw new Error('Enter a question of up to 300 characters.');
  const terms = [...new Set(wordSpans(question).map(word => word.value)
    .filter(word => word && !questionWords.has(word)))];
  if (terms.length > TERM_LIMIT) throw new Error('Use at most 24 distinct search terms. Try a shorter question.');
  return terms;
}

// Prefer the longest matching phrase at each question position. This prevents
// "Karma Yoga" from automatically widening to "Karma" unless separately named.
export function inquiryConcepts(corpus, question) {
  if (!corpus.studyVocabulary) return [];
  const tokens = wordSpans(question);
  const patterns = [...corpus.concepts.values()].flatMap(concept =>
    [concept.label, ...concept.aliases, concept.gloss].map((text, index) => ({
      concept, parts: wordSpans(text).map(word => word.value),
      via: index === concept.aliases.length + 1 ? 'editorial gloss' : 'term or alias'
    })).filter(pattern => pattern.parts.length && pattern.parts.every(Boolean)));
  const found = new Map();
  for (let index = 0; index < tokens.length;) {
    const matches = patterns.filter(({ parts }) => parts.every((part, offset) =>
      tokens[index + offset]?.value === part &&
      (offset === 0 || /^[\s\p{Pd}]+$/u.test(question.slice(tokens[index + offset - 1].end, tokens[index + offset].start)))));
    const longest = Math.max(0, ...matches.map(match => match.parts.length));
    for (const match of matches.filter(match => match.parts.length === longest)) {
      if (!found.has(match.concept.id)) found.set(match.concept.id, {
        concept: match.concept, via: match.via,
        querySpan: question.slice(tokens[index].start, tokens[index + longest - 1].end)
      });
    }
    index += longest || 1;
  }
  return [...found.values()];
}

export function retrieveInquiry(corpus, reviews, question, { workId = '' } = {}) {
  const terms = questionTerms(question);
  const concepts = inquiryConcepts(corpus, question);
  const termSet = new Set(terms);
  const contentTerms = terms.filter(term => !negationWords.has(term));
  const contentSet = new Set(contentTerms);
  const lexical = [];
  let scanned = 0;
  let fullMatches = 0;
  const eligible = passage => isReviewablePassage(passage) && (!workId || passage.workId === workId);
  for (const passage of corpus.passages.values()) {
    if (!eligible(passage)) continue;
    if (!contentTerms.length) continue;
    scanned++;
    // Cheap substring prefilter only; acceptance always requires whole tokens.
    const folded = normaliseVocabulary(passage.text);
    if (!contentTerms.some(term => folded.includes(term))) continue;
    const matched = new Set();
    let first;
    for (const word of wordSpans(passage.text)) {
      if (!termSet.has(word.value)) continue;
      if (contentSet.has(word.value)) first ??= word;
      matched.add(word.value);
    }
    if (!first) continue;
    if (matched.size === terms.length) fullMatches++;
    lexical.push({ passage, matchedTerms: terms.filter(term => matched.has(term)),
      start: first.start, end: first.end, quote: passage.text.slice(first.start, first.end) });
  }
  // Stable sort retains corpus order on ties, not a relevance or truth score.
  lexical.sort((a, b) => b.matchedTerms.length - a.matchedTerms.length);
  const expanded = new Map();
  for (const { concept } of concepts) {
    for (const mention of vocabularyMentions(corpus, concept.id, { workId })) {
      if (!eligible(mention.passage)) continue;
      if (!expanded.has(mention.passage.id)) expanded.set(mention.passage.id, { ...mention, conceptIds: [], spans: [] });
      const group = expanded.get(mention.passage.id);
      group.conceptIds.push(concept.id);
      group.spans.push({ conceptId: concept.id, start: mention.start, end: mention.end, quote: mention.quote });
    }
  }
  const recognizedIds = new Set(concepts.map(({ concept }) => concept.id));
  const localReviews = [...reviews.values()].filter(record =>
    eligible(corpus.passages.get(record.passageId)) &&
    (recognizedIds.has(record.conceptId) || recognizedIds.has(record.targetConceptId)));
  // Prefer passages covering more recognised concepts, retaining discovery order on ties.
  const expansionRows = [...expanded.values()].sort((a, b) => b.conceptIds.length - a.conceptIds.length);
  const status = !contentTerms.length && !concepts.length ? 'no-terms'
    : lexical.length || expanded.size || localReviews.length ? 'candidates' : 'no-matches';
  return { terms, concepts, status, scanned, fullMatches,
    lexicalCount: lexical.length, lexical: lexical.slice(0, INQUIRY_RESULT_LIMIT),
    expansionCount: expanded.size, expanded: expansionRows.slice(0, INQUIRY_RESULT_LIMIT),
    reviewCount: localReviews.length, localReviews: localReviews.slice(0, INQUIRY_RESULT_LIMIT) };
}

export function inquiryDraftStatus(draft, submitted) {
  if (submitted === undefined) return '';
  return draft.trim() === submitted ? '' : 'Question edited. Displayed results are for the last submitted question.';
}

// Use Unicode code points for preview boundaries, keeping the original offsets
// intact for the source inspector. Do not render half a surrogate pair.
export function inquiryPreview(passage, span) {
  const before = Array.from(passage.text.slice(0, span.start));
  const quote = Array.from(span.quote);
  const after = Array.from(passage.text.slice(span.end));
  return {
    before: (before.length > 55 ? '…' : '') + before.slice(-55).join(''),
    quote: quote.slice(0, 160).join(''),
    after: quote.length > 160 ? '…' : after.slice(0, 90).join('') + (after.length > 90 ? '…' : '')
  };
}
