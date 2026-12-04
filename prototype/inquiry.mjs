// Local retrieval only. Search candidates and saved assessments do not answer a question.
import { foldedPassageText, vocabularyMentions, wordSpans } from './vocabulary.mjs';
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
const phraseSeparator = /^[\s\p{Pd}]+$/u;
const CONTEXT_DISTANCE = 160;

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
      (offset === 0 || phraseSeparator.test(question.slice(tokens[index + offset - 1].end, tokens[index + offset].start)))));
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

// Literal English glosses can guide the lexical list without becoming vocabulary evidence.
function addGlossTopics(topics, glosses, words, text) {
  for (const { conceptId, parts } of glosses) {
    if (topics.some(span => span.conceptId === conceptId)) continue;
    const first = words.findIndex((_, index) => parts.every((part, offset) => words[index + offset]?.value === part &&
      (offset === 0 || phraseSeparator.test(text.slice(words[index + offset - 1].end, words[index + offset].start)))));
    if (first >= 0) topics.push({ conceptId, start: words[first].start, end: words[first + parts.length - 1].end });
  }
}

export function retrieveInquiry(corpus, reviews, question, { workId = '' } = {}) {
  const terms = questionTerms(question);
  const concepts = inquiryConcepts(corpus, question);
  const termSet = new Set(terms);
  const contentTerms = terms.filter(term => !negationWords.has(term));
  const contentSet = new Set(contentTerms);
  const lexical = [];
  const expanded = new Map();
  const ranks = new Map();
  const passageFrequency = new Map();
  let scanned = 0;
  let fullMatches = 0;
  const eligible = passage => isReviewablePassage(passage) && (!workId || passage.workId === workId);
  for (const { concept } of concepts) {
    for (const mention of vocabularyMentions(corpus, concept.id, { workId })) {
      if (!expanded.has(mention.passage.id)) expanded.set(mention.passage.id, { ...mention, conceptIds: [], spans: [] });
      const group = expanded.get(mention.passage.id);
      group.conceptIds.push(concept.id);
      group.spans.push({ conceptId: concept.id, start: mention.start, end: mention.end, quote: mention.quote });
    }
  }
  const topicWords = new Set();
  const glosses = [];
  for (const { concept, via, querySpan } of concepts) {
    const parts = wordSpans(querySpan).map(word => word.value);
    for (const part of parts) topicWords.add(part);
    if (via === 'editorial gloss') glosses.push({ conceptId: concept.id, parts });
  }
  for (const passage of corpus.passages.values()) {
    if (!eligible(passage)) continue;
    if (!contentTerms.length) continue;
    scanned++;
    // Cheap substring prefilter only; acceptance always requires whole tokens.
    const folded = foldedPassageText(passage);
    if (!contentTerms.some(term => folded.includes(term))) continue;
    const words = wordSpans(passage.text);
    const mentions = expanded.get(passage.id)?.spans || [];
    const topics = glosses.length ? [...mentions] : mentions;
    addGlossTopics(topics, glosses, words, passage.text);
    const nearby = topics.length ? new Set() : undefined;
    const matched = new Set();
    let first;
    for (const word of words) {
      if (!termSet.has(word.value)) continue;
      if (contentSet.has(word.value)) {
        first ??= word;
        if (!matched.has(word.value)) passageFrequency.set(word.value, (passageFrequency.get(word.value) || 0) + 1);
        if (nearby && !nearby.has(word.value) && !topicWords.has(word.value) && topics.some(span =>
          word.end >= span.start - CONTEXT_DISTANCE && word.start <= span.end + CONTEXT_DISTANCE)) nearby.add(word.value);
      }
      matched.add(word.value);
    }
    if (!first) continue;
    if (matched.size === terms.length) fullMatches++;
    const matchedTerms = terms.filter(term => matched.has(term));
    ranks.set(passage.id, { topics: topics.length, nearby });
    lexical.push({ passage, matchedTerms,
      start: first.start, end: first.end, quote: passage.text.slice(first.start, first.end) });
  }
  // Round weights so equivalent term sets tie regardless of their order in the source.
  // Less common words carry more weight. Negation is displayed but adds no ranking weight.
  const weights = new Map([...passageFrequency].map(([term, frequency]) =>
    [term, Math.round(1000 * (1 + Math.log2((scanned + 1) / (frequency + 1))))]));
  for (const { passage, matchedTerms } of lexical) {
    const rank = ranks.get(passage.id);
    rank.context = rank.nearby ? [...rank.nearby].reduce((score, term) => score + weights.get(term), 0) : 0;
    rank.coverage = matchedTerms.reduce((score, term) => score + (weights.get(term) || 0), 0);
  }
  function compareContext(a, b) {
    const left = ranks.get(a.passage.id), right = ranks.get(b.passage.id);
    return (right?.context || 0) - (left?.context || 0) || (right?.coverage || 0) - (left?.coverage || 0) ||
      Number(Boolean(a.passage.structure?.headingLevel)) - Number(Boolean(b.passage.structure?.headingLevel));
  }
  // Stable ties retain corpus order. Ranking conveys no claim about a passage's authority or truth.
  lexical.sort((a, b) => ranks.get(b.passage.id).topics - ranks.get(a.passage.id).topics || compareContext(a, b));
  const recognizedIds = new Set(concepts.map(({ concept }) => concept.id));
  const localReviews = [...reviews.values()].filter(record =>
    eligible(corpus.passages.get(record.passageId)) &&
    (recognizedIds.has(record.conceptId) || recognizedIds.has(record.targetConceptId)));
  const expansionRows = [...expanded.values()].sort((a, b) => b.conceptIds.length - a.conceptIds.length || compareContext(a, b));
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
