// Editorial search vocabulary, not a claim about doctrine or a reviewed ontology.
// See docs/study-vocabulary.md for selection sources and limitations.
import { normalise, normaliseVocabulary, structuralRole } from './core.mjs';

const entries = [
  ['abhyasa', 'Abhyāsa', 'Sustained practice', ['अभ्यास']],
  ['atman', 'Ātman', 'Self', ['आत्मन्', 'आत्मा']],
  ['bhakti-yoga', 'Bhakti Yoga', 'Devotional practice', ['Bhakti-Yoga', 'Bhaktiyoga', 'भक्तियोग', 'भक्ति योग']],
  ['brahman', 'Brahman', 'Ultimate reality', ['ब्रह्मन्', 'ब्रह्म']],
  ['dharma', 'Dharma', 'Duty, order and right conduct', ['धर्म']],
  ['jnana-yoga', 'Jñāna Yoga', 'Path of knowledge', ['Jnana-Yoga', 'Jnanayoga', 'Gyana Yoga', 'ज्ञानयोग', 'ज्ञान योग']],
  ['karma', 'Karma', 'Action and its consequences', ['कर्म']],
  ['karma-yoga', 'Karma Yoga', 'Yoga of action', ['Karma-Yoga', 'Karmayoga', 'कर्मयोग', 'कर्म योग']],
  ['moksha', 'Mokṣa', 'Liberation', ['Moksha', 'मोक्ष']],
  ['raja-yoga', 'Rāja Yoga', 'Meditative discipline', ['Raja-Yoga', 'Rajayoga', 'राजयोग', 'राज योग']],
  ['sadhana', 'Sādhanā', 'Spiritual practice', ['साधना']],
  ['samadhi', 'Samādhi', 'Meditative absorption', ['समाधि']],
  ['vairagya', 'Vairāgya', 'Dispassion', ['वैराग्य']],
  ['viveka', 'Viveka', 'Discernment', ['विवेक']]
];

export function withStudyVocabulary(corpus) {
  // Never overwrite a supplied concept index or add associations to source records.
  if (corpus.concepts.size) return corpus;
  const concepts = new Map(entries.map(([key, label, gloss, aliases]) => {
    const id = 'vocabulary-' + key;
    return [id, { id, label, gloss, aliases: [normalise(label), ...aliases].filter((alias, index, all) => alias !== label && all.indexOf(alias) === index) }];
  }));
  return { ...corpus, concepts, studyVocabulary: true };
}

export const wordSpans = text => [...text.matchAll(/[\p{L}\p{M}\p{N}\u200c\u200d]+/gu)].map(match => {
  const word = match[0];
  const value = /^[A-Za-z0-9]+$/.test(word) ? word.toLowerCase() : normaliseVocabulary(word);
  return { value, start: match.index, end: match.index + word.length };
});

const foldedPassages = new WeakMap();
export function foldedPassageText(passage) {
  const cached = foldedPassages.get(passage);
  if (cached?.text === passage.text) return cached.folded;
  const folded = normaliseVocabulary(passage.text);
  foldedPassages.set(passage, { text: passage.text, folded });
  return folded;
}

function firstMention(passage, alternatives) {
  const folded = foldedPassageText(passage);
  if (!alternatives.some(parts => folded.includes(parts[0]))) return;
  const { text } = passage;
  const tokens = wordSpans(text);
  for (let index = 0; index < tokens.length; index++) {
    for (const parts of alternatives) {
      if (!parts.every((part, offset) => tokens[index + offset]?.value === part &&
        (offset === 0 || /^[\s\p{Pd}]+$/u.test(text.slice(tokens[index + offset - 1].end, tokens[index + offset].start))))) continue;
      const start = tokens[index].start;
      const end = tokens[index + parts.length - 1].end;
      return { start, end, quote: text.slice(start, end) };
    }
  }
}

// shortcut: compute one concept's first literal match per passage on demand;
// move to a term index only if measured lookup latency or memory warrants it.
const mentionCache = new WeakMap();
export function vocabularyMentions(corpus, id, { workId = '', includeStructural = false } = {}) {
  const concept = corpus.studyVocabulary && corpus.concepts.get(id);
  if (!concept) throw new Error('Unknown study vocabulary entry');
  if (!mentionCache.has(corpus)) mentionCache.set(corpus, new Map());
  const cache = mentionCache.get(corpus);
  if (!cache.has(id)) {
    const alternatives = [concept.label, ...concept.aliases].map(alias => wordSpans(alias).map(word => word.value))
      .filter(parts => parts.length);
    const matches = [];
    for (const passage of corpus.passages.values()) {
      const mention = firstMention(passage, alternatives);
      if (mention) matches.push({ passage, ...mention });
    }
    cache.set(id, matches);
  }
  return cache.get(id).filter(({ passage }) =>
    (!workId || passage.workId === workId) && (includeStructural || !structuralRole(passage)));
}
