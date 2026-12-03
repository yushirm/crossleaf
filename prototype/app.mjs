import { validateCorpus, searchCorpus, conceptContext, evidenceParts, adjacentPassages, loadCompiledLibrary } from './core.mjs';

import { withStudyVocabulary, vocabularyMentions } from './vocabulary.mjs';

const byId = id => document.getElementById(id);
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const button = (label, action, className) => {
  const element = make('button', label, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
};
let corpus;
let selection;
let importController;

function beginImport() {
  importController?.abort();
  importController = new AbortController();
  return importController.signal;
}

function showPassage(passage, evidence, mention) {
  const work = corpus.works.get(passage.workId);
  const excerpt = make('blockquote');
  if (evidence) excerpt.append(document.createTextNode(evidence.before), make('mark', evidence.quote), document.createTextNode(evidence.after));
  else if (mention) excerpt.append(document.createTextNode(passage.text.slice(0, mention.start)), make('mark', mention.quote), document.createTextNode(passage.text.slice(mention.end)));
  else excerpt.textContent = passage.text;
  const content = [
    make('h3', work.title), make('p', work.author + ' · ' + work.edition, 'meta'),
    make('p', passage.locator + ' · ' + passage.id + ' · ' + work.language, 'meta'),
    excerpt, make('p', work.sourceType + ' · ' + work.source, 'meta'), make('p', work.rights + ' · ' + work.rightsNotice, 'meta')
  ];
  if (mention) content.unshift(make('p', 'Terminology match (normalised spelling) · not a reviewed concept association', 'unreviewed'));
  if (passage.role) content.unshift(make('p', passage.role === 'publication' ? 'Publication matter · excluded from study search by default' : 'Contents entry · excluded from study search by default', 'meta'));
  if (evidence) content.unshift(make('p', evidence.status === 'reviewed' ? 'Reviewed source relationship' : 'Unreviewed inference; the proposed relationship has not been established by review.', evidence.status === 'unreviewed' ? 'unreviewed' : 'meta'));
  if (passage.source && typeof passage.source.url === 'string' && typeof passage.source.sha256 === 'string') {
    content.push(make('p', 'Original source: ' + passage.source.url, 'meta'), make('p', 'Original SHA-256: ' + passage.source.sha256, 'meta'));
  }
  if (evidence?.reviewNote) content.push(make('p', 'Review rationale: ' + evidence.reviewNote, 'meta'));
  const { previous, next, position, total } = adjacentPassages(corpus, passage.id);
  const navigation = make('div', undefined, 'passage-navigation');
  const back = button('Previous passage', () => showPassage(previous));
  const forward = button('Next passage', () => showPassage(next));
  back.disabled = !previous;
  forward.disabled = !next;
  navigation.append(back, make('span', position + ' / ' + total, 'meta'), forward);
  content.push(navigation);
  byId('passage').replaceChildren(...content);
  byId('reader-title').focus();
}

function renderResults() {
  const found = searchCorpus(corpus, byId('query').value, {
    workId: byId('work-filter').value, includeStructural: byId('include-structural').checked
  });
  const results = byId('results');
  results.replaceChildren(make('p', found.concepts.length + (corpus.studyVocabulary ? ' vocabulary entries' : ' concepts') + ' · ' + found.passages.length + ' text search matches', 'meta'));
  const addList = (title, entries, action, label, previewText = false) => {
    results.append(make('h3', title));
    const list = make('ul');
    if (!entries.length) {
      results.append(make('p', 'No matches.'));
      return;
    }
    const batchSize = 50;
    let shown = 0;
    const count = make('p', undefined, 'meta');
    count.setAttribute('role', 'status');
    const more = button('Show more ' + title.toLowerCase(), () => appendBatch(true));
    function appendBatch(moveFocus = false) {
      const start = shown;
      for (const entry of entries.slice(shown, shown + batchSize)) {
        const item = make('li');
        const result = button(label(entry), () => action(entry));
        if (previewText) {
          const preview = entry.text.length > 160 ? entry.text.slice(0, 160) + '…' : entry.text;
          result.append(make('span', preview, 'result-preview'));
        }
        item.append(result);
        list.append(item);
      }
      shown = list.children.length;
      count.textContent = 'Showing ' + shown + ' of ' + entries.length;
      more.hidden = shown === entries.length;
      if (moveFocus) list.children[start]?.firstElementChild?.focus();
    }
    results.append(count, list, more);
    appendBatch();
  };
  addList(corpus.studyVocabulary ? 'Study vocabulary' : 'Concepts', found.concepts, c => showConcept(c.id), c => c.label);
  addList('Text search', found.passages, p => showPassage(p), p => corpus.works.get(p.workId).title + ' · ' + p.locator, true);
}

function showVocabularyConcept(id, focus) {
  const concept = corpus.concepts.get(id);
  const mentions = vocabularyMentions(corpus, id, {
    workId: byId('work-filter').value, includeStructural: byId('include-structural').checked
  });
  const graph = byId('graph');
  const editions = new Set(mentions.map(match => match.passage.workId));
  const list = make('ul');
  const status = make('p', undefined, 'meta');
  status.setAttribute('role', 'status');
  const more = button('Show more mentions', () => appendBatch(true));
  let shown = 0;
  function appendBatch(moveFocus = false) {
    const start = shown;
    for (const match of mentions.slice(shown, shown + 50)) {
      const { passage } = match;
      const item = make('li');
      const result = button(corpus.works.get(passage.workId).title + ' · ' + passage.locator,
        () => showPassage(passage, undefined, match));
      const before = passage.text.slice(Math.max(0, match.start - 55), match.start);
      const after = passage.text.slice(match.end, match.end + 90);
      const preview = make('span', undefined, 'result-preview');
      preview.append(document.createTextNode((match.start > 55 ? '…' : '') + before),
        make('mark', match.quote), document.createTextNode(after + (match.end + 90 < passage.text.length ? '…' : '')));
      result.append(preview);
      item.append(result);
      list.append(item);
    }
    shown = list.children.length;
    status.textContent = 'Showing ' + shown + ' of ' + mentions.length + ' matching passages';
    more.hidden = shown === mentions.length;
    if (moveFocus) list.children[start]?.firstElementChild?.focus();
  }
  graph.replaceChildren(make('h3', concept.label), make('p', concept.gloss),
    make('p', 'Editorial search gloss · meanings depend on source and tradition.', 'meta'),
    make('p', concept.aliases.join(' · '), 'meta'),
    make('p', 'Unreviewed terminology matches · not a claim about doctrine or a verified relationship.', 'unreviewed'),
    make('h3', 'Source mentions'),
    make('p', mentions.length.toLocaleString() + ' matching passages across ' + editions.size + ' editions. Respects the edition and structural filters.', 'meta'),
    status, list, more);
  if (!mentions.length) graph.append(make('p', 'No literal matches in the selected material. Other expressions or translations may still discuss this concept.'));
  appendBatch();
  if (focus) byId('explore-title').focus();
}

function showConcept(id, focus = true) {
  selection = id;
  if (corpus.studyVocabulary) return showVocabularyConcept(id, focus);
  const { concept, incoming, outgoing, passages } = conceptContext(corpus, id);
  const graph = byId('graph');
  const map = make('div', undefined, 'map');
  map.setAttribute('role', 'group');
  map.setAttribute('aria-label', 'Focused concept map');
  const column = (edges, direction) => {
    const div = make('div', undefined, 'map-column ' + direction);
    div.append(make('p', direction === 'incoming' ? 'Incoming →' : '→ Outgoing'));
    for (const edge of edges.slice(0, 4)) {
      const other = corpus.concepts.get(direction === 'incoming' ? edge.from : edge.to);
      div.append(button(other.label + (edge.status === 'unreviewed' ? ' (unreviewed)' : ''), () => showConcept(other.id), 'node'));
    }
    if (!edges.length) div.append(make('p', 'None'));
    if (edges.length > 4) div.append(make('p', '+' + (edges.length - 4) + ' below'));
    return div;
  };
  map.append(column(incoming, 'incoming'), make('div', concept.label, 'focus-node'), column(outgoing, 'outgoing'));
  graph.replaceChildren(make('h3', concept.label), make('p', concept.aliases.join(' · '), 'meta'), map, make('h3', 'Relationships'));
  const edges = [...incoming, ...outgoing];
  if (!edges.length) graph.append(make('p', 'No relationships recorded.'));
  for (const edge of edges) {
    const from = corpus.concepts.get(edge.from).label;
    const to = corpus.concepts.get(edge.to).label;
    const item = make('div', undefined, 'connection');
    item.append(make('p', from + ' → ' + edge.label + ' → ' + to), make('p', edge.status === 'unreviewed' ? 'Unreviewed inference · not an established teaching' : 'Reviewed relationship', edge.status === 'unreviewed' ? 'unreviewed' : 'meta'), button('Inspect evidence', () => {
      const evidence = evidenceParts(corpus, edge.id);
      showPassage(evidence.passage, evidence);
    }));
    graph.append(item);
  }
  graph.append(make('h3', 'Related passages'));
  for (const passage of passages) graph.append(button(corpus.works.get(passage.workId).title + ' · ' + passage.locator, () => showPassage(passage)));
  if (!passages.length) graph.append(make('p', 'No related passages recorded.'));
  if (focus) byId('explore-title').focus();
}

function loadCorpus(input, demo = false) {
  showCorpus(validateCorpus(input, { publicOnly: demo }), demo ? 'Synthetic demonstration only. No scripture or Sivananda quotation is included.' : 'Local user-supplied corpus. Attribution, review and rights metadata are supplied by its creator; not independently verified.');
}

function showCorpus(validated, status) {
  corpus = withStudyVocabulary(validated);
  byId('error').textContent = '';
  byId('status').textContent = status;
  const filter = byId('work-filter');
  const all = make('option', 'All editions');
  all.value = '';
  filter.replaceChildren(all);
  for (const work of [...corpus.works.values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))) {
    const option = make('option', work.title + ' · ' + work.edition + ' · ' + work.id.slice(-8));
    option.value = work.id;
    filter.append(option);
  }
  filter.value = '';
  byId('include-structural').checked = false;
  const structuralCount = [...corpus.passages.values()].filter(p => p.role).length;
  byId('structural-status').textContent = structuralCount
    ? structuralCount.toLocaleString() + ' publication/contents blocks identified; hidden from study search by default.'
    : 'No structural blocks labelled. Older packs require recompilation; unclassified text is not verified teaching.';
  filter.disabled = corpus.works.size < 2;
  byId('query').value = '';
  byId('passage').replaceChildren(make('p', 'Select a passage or inspect a relationship.'));
  renderResults();
  if (corpus.studyVocabulary) {
    // A source-only import should not scan an arbitrary concept before the reader chooses one.
    selection = undefined;
    byId('graph').replaceChildren(make('p', 'Choose a study vocabulary entry to discover matching source passages. Text search results are separate; a term match is not a reviewed association.'));
  } else if (corpus.concepts.size) showConcept(corpus.concepts.has(selection) ? selection : corpus.concepts.keys().next().value, false);
  else {
    selection = undefined;
    byId('graph').replaceChildren(make('p', 'No reviewed concept index has been built for this corpus yet. Search and read the source passages.'));
  }
}
byId('query').addEventListener('input', () => { if (corpus) renderResults(); });
function refreshFilters() {
  if (!corpus) return;
  renderResults();
  if (corpus.studyVocabulary && selection) showConcept(selection, false);
}
byId('work-filter').addEventListener('change', refreshFilters);
byId('include-structural').addEventListener('change', refreshFilters);
byId('library').addEventListener('change', async event => {
  const files = Array.from(event.target.files);
  if (!files.length) return;
  event.target.value = '';
  const signal = beginImport();
  byId('error').textContent = '';
  byId('progress').textContent = 'Verifying current library packs…';
  try {
    const validated = await loadCompiledLibrary(files, { signal });
    if (!signal.aborted) {
      showCorpus(validated, 'Private local library · ' + validated.works.size + ' editions · ' + validated.passages.size.toLocaleString() + ' passages. Extraction and passage-level attribution not independently reviewed.');
    }
  } catch (error) {
    if (!signal.aborted) byId('error').textContent = 'Library import failed; previous corpus unchanged. ' + error.message;
  } finally {
    if (!signal.aborted) byId('progress').textContent = '';
  }
});
byId('import').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  const signal = beginImport();
  byId('progress').textContent = '';
  byId('error').textContent = '';
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Prototype limit: 10 MiB per corpus.');
    const parsed = JSON.parse(await file.text());
    if (!signal.aborted) loadCorpus(parsed);
  } catch (error) {
    if (!signal.aborted) byId('error').textContent = 'Import failed; previous corpus unchanged. ' + error.message;
  }
});
try {
  const response = await fetch('./demo.json');
  if (!response.ok) throw new Error('Demo could not load (HTTP ' + response.status + ')');
  const demo = await response.json();
  if (!corpus) loadCorpus(demo, true);
} catch (error) {
  if (!corpus) byId('error').textContent = error.message + '. Serve this directory over local HTTP or open a local corpus.';
}
