// The imported corpus is data, never executable code.
export function validateCorpus(input, { publicOnly = false } = {}) {
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  const records = (items, name, allowEmpty = false) => {
    require(Array.isArray(items) && (allowEmpty || items.length > 0), name + (allowEmpty ? ' must be an array' : ' must be a nonempty array'));
    const byId = new Map();
    for (const item of items) {
      require(item && nonempty(item.id) && !byId.has(item.id), 'Invalid or duplicate ' + name + ' ID');
      byId.set(item.id, item);
    }
    return byId;
  };
  require(input && input.version === 1, 'Unsupported corpus version');
  const works = records(input.works, 'work');
  const concepts = records(input.concepts, 'concept', true);
  const passages = records(input.passages, 'passage');
  const relationships = records(input.relationships, 'relationship', true);
  for (const work of works.values()) {
    for (const field of ['title', 'author', 'edition', 'language', 'source', 'sourceType', 'rights', 'rightsNotice']) {
      require(nonempty(work[field]), 'Missing work ' + field + ': ' + work.id);
    }
    require(['public', 'local', 'unknown', 'pending', 'restricted'].includes(work.rights), 'Invalid rights status: ' + work.id);
    require(!publicOnly || work.rights === 'public', 'Public bundle contains uncleared work: ' + work.id);
  }
  for (const concept of concepts.values()) {
    require(nonempty(concept.label) && Array.isArray(concept.aliases) && concept.aliases.every(nonempty), 'Invalid concept: ' + concept.id);
  }
  for (const passage of passages.values()) {
    require(works.has(passage.workId) && nonempty(passage.locator) && nonempty(passage.text), 'Invalid passage: ' + passage.id);
    require(Array.isArray(passage.conceptIds) && new Set(passage.conceptIds).size === passage.conceptIds.length && passage.conceptIds.every(id => concepts.has(id)), 'Invalid passage concepts: ' + passage.id);
  }
  for (const edge of relationships.values()) {
    require(concepts.has(edge.from) && concepts.has(edge.to) && edge.from !== edge.to && nonempty(edge.label), 'Invalid relationship: ' + edge.id);
    require(['reviewed', 'unreviewed'].includes(edge.status), 'Invalid relationship status: ' + edge.id);
    if (edge.status === 'reviewed') require(nonempty(edge.reviewNote), 'Missing review rationale: ' + edge.id);
    if ('reviewNote' in edge) require(nonempty(edge.reviewNote), 'Invalid review rationale: ' + edge.id);
    const passage = passages.get(edge.evidence?.passageId);
    const { start, end, quote } = edge.evidence ?? {};
    require(passage && nonempty(quote) && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= passage.text.length && passage.text.slice(start, end) === quote, 'Evidence does not match source: ' + edge.id);
  }
  return { works, concepts, passages, relationships };
}

// Fold Latin transliteration accents without removing vowel signs from Indic scripts.
const normalise = value => value.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase().trim();
export function searchCorpus(corpus, query) {
  const terms = normalise(query).split(/\s+/).filter(Boolean);
  const matches = value => {
    const searchable = normalise(value);
    return terms.every(term => searchable.includes(term));
  };
  return {
    concepts: [...corpus.concepts.values()].filter(c => matches([c.label, ...c.aliases].join(' '))),
    passages: [...corpus.passages.values()].filter(p => matches([p.text, p.locator, corpus.works.get(p.workId).title].join(' ')))
  };
}

export function conceptContext(corpus, id) {
  if (!corpus.concepts.has(id)) throw new Error('Unknown concept: ' + id);
  const connections = [...corpus.relationships.values()].filter(edge => edge.from === id || edge.to === id);
  return {
    concept: corpus.concepts.get(id),
    incoming: connections.filter(edge => edge.to === id),
    outgoing: connections.filter(edge => edge.from === id),
    passages: [...corpus.passages.values()].filter(p => p.conceptIds.includes(id))
  };
}

export function evidenceParts(corpus, edgeId) {
  const edge = corpus.relationships.get(edgeId);
  if (!edge) throw new Error('Unknown relationship: ' + edgeId);
  const passage = corpus.passages.get(edge.evidence.passageId);
  const { start, end } = edge.evidence;
  return {
    passage, work: corpus.works.get(passage.workId), status: edge.status,
    before: passage.text.slice(0, start), quote: edge.evidence.quote,
    after: passage.text.slice(end), reviewNote: edge.reviewNote
  };
}
