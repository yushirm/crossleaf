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
  const seenHeadings = new Map();
  for (const passage of passages.values()) {
    require(works.has(passage.workId) && nonempty(passage.locator) && nonempty(passage.text), 'Invalid passage: ' + passage.id);
    if ('role' in passage) require(['publication', 'contents'].includes(passage.role), 'Invalid structural passage role: ' + passage.id);
    if ('structure' in passage) {
      const structure = passage.structure;
      const error = 'Invalid passage structure: ' + passage.id;
      require(structure && typeof structure === 'object' && !Array.isArray(structure), error);
      const { headingLevel, headings, lines, kind, element } = structure;
      if ('headingLevel' in structure) require(Number.isInteger(headingLevel) && headingLevel >= 1 && headingLevel <= 6, error);
      if ('lines' in structure) require(Array.isArray(lines) && lines.every(line => typeof line === 'string') &&
        lines.filter(Boolean).length > 1 && lines.filter(Boolean).join(' ') === passage.text, error);
      if ('kind' in structure) require(['contents', 'footnote', 'editorial', 'references', 'verse'].includes(kind), error);
      if ('element' in structure) require(['li', 'td', 'th', 'pre', 'blockquote'].includes(element), error);
      if ('headings' in structure) {
        require(Array.isArray(headings), error);
        let level = 0;
        for (const id of headings) {
          const parent = seenHeadings.get(id);
          // Older v1 packs could carry heading context across EPUB members.
          // Validate the reference, but don't reject these still-readable packs.
          require(parent && parent.workId === passage.workId && nonempty(passage.source?.fileId) &&
            parent.source?.fileId === passage.source.fileId && parent.structure.headingLevel > level, error);
          level = parent.structure.headingLevel;
        }
        if (headingLevel !== undefined) require(level < headingLevel, error);
      }
      if (headingLevel && !passage.role) seenHeadings.set(passage.id, passage);
    }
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
export const normalise = value => value.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase().trim();
// Study vocabulary accepts orthographic variants without changing ordinary text search.
export const normaliseVocabulary = value => normalise(value.replace(/[\u200c\u200d]/g, '')).replace(/[\s\p{Pd}]+/gu, ' ');

export function structuralRole(passage) {
  return passage.role ?? (passage.structure?.kind === 'contents' ? 'contents' : undefined);
}

// shortcut: cached linear search for a laptop-sized corpus; adopt an index if measured latency warrants it.
const searchablePassages = new WeakMap();
export function searchCorpus(corpus, query, { workId = '', includeStructural = false } = {}) {
  const terms = normalise(query).split(/\s+/).filter(Boolean);
  const matches = value => terms.every(term => value.includes(term));
  const vocabularyTerms = corpus.studyVocabulary ? normaliseVocabulary(query).split(/\s+/).filter(Boolean) : [];
  if (!searchablePassages.has(corpus)) {
    searchablePassages.set(corpus, [...corpus.passages.values()].map(p => ({
      passage: p, searchable: normalise([p.text, p.locator, corpus.works.get(p.workId).title].join(' '))
    })));
  }
  return {
    concepts: [...corpus.concepts.values()].filter(c => {
      if (!corpus.studyVocabulary) return matches(normalise([c.label, ...c.aliases].join(' ')));
      const searchable = normaliseVocabulary([c.label, ...c.aliases, c.gloss].join(' '));
      return vocabularyTerms.every(term => searchable.includes(term));
    }),
    passages: searchablePassages.get(corpus)
      .filter(({ passage, searchable }) => (!workId || passage.workId === workId) && (includeStructural || !structuralRole(passage)) && matches(searchable))
      .map(({ passage }) => passage)
  };
}

export function adjacentPassages(corpus, passageId) {
  const passage = corpus.passages.get(passageId);
  if (!passage) throw new Error('Unknown passage: ' + passageId);
  const ordered = [...corpus.passages.values()].filter(p => p.workId === passage.workId);
  const index = ordered.findIndex(p => p.id === passageId);
  return { previous: ordered[index - 1], next: ordered[index + 1], position: index + 1, total: ordered.length };
}

// Read only the current report, catalogue and referenced packs. Never read originals,
// retired packs or arbitrary paths supplied by the report.
export async function loadCompiledLibrary(files, { signal } = {}) {
  signal?.throwIfAborted();
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  const byPath = new Map();
  for (const file of files) {
    const path = file.webkitRelativePath;
    require(typeof path === 'string' && path && !byPath.has(path), 'Missing or duplicate library path');
    byPath.set(path, file);
  }
  const reports = [...byPath.keys()].filter(path => /^[^/]+\/reports\/sivananda-compile\.json$/.test(path));
  require(reports.length === 1, 'Select the crossleaf-data folder containing the current compilation report');
  const root = reports[0].split('/')[0];
  const maxFileBytes = 10 * 1024 * 1024;
  const readBytes = async file => {
    signal?.throwIfAborted();
    require(file && file.size <= maxFileBytes, 'Missing or oversized library metadata or pack');
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal?.throwIfAborted();
    return bytes;
  };
  const parse = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const report = parse(await readBytes(byPath.get(reports[0])));
  const catalogue = parse(await readBytes(byPath.get(root + '/catalogue/sivananda.json')));
  require(catalogue?.schema_version === 1 && catalogue.editions && catalogue.files, 'Unsupported acquisition catalogue');
  require(report?.language === 'English' && Array.isArray(report.editions) && report.editions.length, 'No current compiled English editions');
  const active = new Set(catalogue.active_file_ids ?? Object.keys(catalogue.files));
  const combined = { version: 1, works: [], passages: [], concepts: [], relationships: [] };
  const seen = new Set();
  let totalBytes = 0;
  for (const entry of report.editions) {
    signal?.throwIfAborted();
    require(/^edition-[0-9a-f]{24}$/.test(entry.edition) && /^[0-9a-f]{64}$/.test(entry.sha256), 'Invalid report edition or hash');
    require(!seen.has(entry.edition), 'Duplicate edition in compilation report');
    seen.add(entry.edition);
    const edition = catalogue.editions[entry.edition];
    require(edition?.language?.toLowerCase() === 'english' && edition.rights?.local_access === 'publisher_offers_free_access', 'Edition no longer eligible for local access; recompile');
    require(Array.isArray(entry.files) && entry.files.length && new Set(entry.files).size === entry.files.length, 'Invalid report source files');
    const selected = new Set(entry.files);
    for (const id of selected) {
      const original = catalogue.files[id];
      require(active.has(id) && original?.edition_id === entry.edition && ['downloaded', 'duplicate'].includes(original.status), 'Source file no longer eligible; recompile');
    }
    const expectedPath = 'compiled/sivananda/' + entry.edition + '-' + entry.sha256 + '.json';
    require(entry.path === expectedPath, 'Unexpected compiled pack path');
    const file = byPath.get(root + '/' + expectedPath);
    require(file, 'Missing current pack: ' + entry.edition);
    totalBytes += file.size;
    // shortcut: bounded memory-only import; replace with an on-disk index for larger collections.
    require(totalBytes <= 128 * 1024 * 1024, 'Library exceeds the 128 MiB prototype import limit');
    const bytes = await readBytes(file);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    signal?.throwIfAborted();
    require(digest === entry.sha256, 'Compiled pack hash mismatch: ' + entry.edition);
    const pack = parse(bytes);
    require(pack?.version === 1 && Array.isArray(pack.works) && pack.works.length === 1 && pack.works[0].id === entry.edition, 'Pack edition mismatch');
    require(pack.works[0].title === edition.title && entry.title === edition.title && pack.works[0].language === edition.language, 'Pack metadata mismatch');
    require(['local', 'restricted'].includes(pack.works[0].rights), 'Unexpected private pack rights');
    require(Array.isArray(pack.passages) && pack.passages.length === entry.passages && pack.passages.length > 0, 'Pack passage count mismatch');
    require(Array.isArray(pack.concepts) && !pack.concepts.length && Array.isArray(pack.relationships) && !pack.relationships.length, 'Expected source-only compiler pack');
    for (const passage of pack.passages) {
      const source = passage?.source;
      const original = catalogue.files[source?.fileId];
      require(passage?.workId === entry.edition && selected.has(source?.fileId) && source.sha256 === original.sha256 && source.url === (original.resolved_url || original.download_url), 'Passage provenance mismatch; recompile');
      require(Number.isInteger(source.block) && source.block > 0, 'Missing source block locator');
      if (original.format === 'pdf') require(Number.isInteger(source.page) && source.page > 0, 'Missing PDF page locator');
      if (original.format === 'epub') require(typeof source.member === 'string' && source.member.length > 0, 'Missing EPUB member locator');
    }
    combined.works.push(pack.works[0]);
    combined.passages.push(...pack.passages);
  }
  signal?.throwIfAborted();
  return validateCorpus(combined);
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
