// Editorial reading prompts, not source quotations or asserted doctrinal edges.
// The sequence is a reading aid; it is not a spiritual ranking or prescription.
import { vocabularyMentions } from './vocabulary.mjs';
import { isReviewablePassage } from './reviews.mjs';

const journeys = [
  { id: 'practice', title: 'Practice and discernment', steps: [
    ['abhyasa', 'How does this passage describe practice? What context or audience does it identify?'],
    ['vairagya', 'What meaning does the source give to dispassion? Distinguish the words of the source from your own interpretation.'],
    ['viveka', 'What distinctions does the passage ask the reader to make? Compare with an earlier passage without assuming equivalence.'],
    ['sadhana', 'What does the source include under spiritual practice? Are the conditions or limits stated?']
  ] },
  { id: 'action', title: 'Action and the paths of Yoga', steps: [
    ['dharma', 'In this source, how is duty or right conduct discussed? Identify the setting before drawing a general conclusion.'],
    ['karma', 'How is action described? Look for what the passage explicitly says rather than inferring consequences.'],
    ['karma-yoga', 'Compare descriptions of action with a passage selected earlier. What is shared and what differs?'],
    ['bhakti-yoga', 'How does this source describe devotion? Does it actually state a relationship to action, or is that your question?']
  ] },
  { id: 'self', title: 'Self, knowledge and liberation', steps: [
    ['atman', 'How does the source use this term? Is the passage a quotation, translation, commentary or teaching, if that can be established?'],
    ['brahman', 'What does the source say about Brahman? Do not assume that a shared English gloss establishes identity.'],
    ['jnana-yoga', 'How is knowledge described here? Look for explicit qualifications and context.'],
    ['moksha', 'What does the passage say about liberation? Compare the evidence with your earlier reading; leave unresolved questions open.']
  ] }
];

export function studyJourneys(corpus) {
  if (!corpus.studyVocabulary) return [];
  return journeys.filter(journey => journey.steps.every(([key]) => corpus.concepts.has('vocabulary-' + key)))
    .map(journey => ({
      id: journey.id, title: journey.title,
      steps: journey.steps.map(([key, prompt]) => ({ conceptId: 'vocabulary-' + key, prompt }))
    }));
}

export function journeyEvidence(corpus, reviews, conceptId, { workId = '' } = {}) {
  const mentions = vocabularyMentions(corpus, conceptId, { workId })
    .filter(({ passage }) => isReviewablePassage(passage));
  const associations = [];
  const relationships = [];
  for (const record of reviews.values()) {
    const passage = corpus.passages.get(record.passageId);
    if (!isReviewablePassage(passage) || (workId && passage.workId !== workId)) continue;
    if (record.targetConceptId === undefined && record.conceptId === conceptId) associations.push(record);
    else if (record.targetConceptId !== undefined &&
      (record.conceptId === conceptId || record.targetConceptId === conceptId)) relationships.push(record);
  }
  return { mentions, associations, relationships };
}

export function setStepRead(journey, completed, index, read) {
  if (!Number.isInteger(index) || index < 0 || index >= journey.steps.length) throw new Error('Unknown study step');
  const next = new Set(completed);
  if (read) next.add(index);
  else next.delete(index);
  return next;
}
