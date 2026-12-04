import { validateCorpus, searchCorpus, structuralRole, conceptContext, evidenceParts, adjacentPassages, loadCompiledLibrary } from './core.mjs';
import { loadRemoteContent } from './remote-content.mjs';

import { withStudyVocabulary, vocabularyMentions } from './vocabulary.mjs';
import { atlasOverview, editionEvidence, atlasGuides, editionScope } from './atlas.mjs';
import { emptyComparison, pinPassage, clearComparisonSlot, comparisonSources, comparisonSlotLabel } from './comparison.mjs';
import { studyJourneys, journeyEvidence, setStepRead, reviewConceptDefault, journeyEvidenceLabel, resumeJourneyStep } from './journeys.mjs';
import { retrieveInquiry, QUESTION_LIMIT, INQUIRY_RESULT_LIMIT, inquiryDraftStatus, inquiryPreview } from './inquiry.mjs';
import { makeReview, sourceSelection, reviewKey, serializeReviewNotebook, readReviewNotebook, isReviewablePassage, reviewedConnections, relationshipNeighbours, REVIEW_LIMIT, REVIEW_FILE_LIMIT } from './reviews.mjs';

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
let readerWorkId;
let comparison = emptyComparison();
let refreshComparisonControls = () => {};
let atlasOpen = false;
let journeyId;
let journeyStep = 0;
let journeyProgress = new Map();
let journeyPositions = new Map();
let inquiryOpen = false;
let inquiryDraft = '';
let inquiryQuestion;
let atlasObserver;
let importController;
let reviews = new Map();
let reviewsDirty = false;
let notebookRequest = 0;
let hasUnsavedDraft = () => false;

function updateReviewStatus(message = '') {
  const relationships = [...reviews.values()].filter(record => record.targetConceptId !== undefined).length;
  byId('review-status').textContent = (reviews.size - relationships) + ' local associations · ' + relationships + ' local relationships. ' +
    (reviewsDirty ? 'Edited in this session; verify your private export before leaving. ' : '') + message;
}

function confirmReviewReplacement() {
  return !(reviewsDirty || hasUnsavedDraft()) || window.confirm('Discard the current review notebook or unsaved draft? Save the draft and verify your private export first if you want to keep them.');
}

window.addEventListener('beforeunload', event => {
  if (reviewsDirty || hasUnsavedDraft()) { event.preventDefault(); event.returnValue = ''; }
});

function beginImport() {
  importController?.abort();
  importController = new AbortController();
  return importController.signal;
}

function updateReaderScope() {
  const scope = editionScope(corpus, byId('work-filter').value, readerWorkId);
  byId('reader-scope').textContent = scope.readerOutsideFilter
    ? 'The open passage is outside the active edition filter. It remains open to preserve your reading position and review draft.'
    : '';
}

function renderComparison(message = '') {
  const panel = byId('comparison-panel');
  const sources = comparisonSources(corpus, comparison);
  panel.hidden = sources.every(source => source === null);
  if (panel.hidden) byId('comparison-details').open = false;
  const count = sources.filter(Boolean).length + ' of 2 passages pinned';
  byId('comparison-status').textContent = message ? message + ' · ' + count : count;
  byId('comparison-summary').textContent = 'Compare passages · ' + count;
  const columns = sources.map((source, slot) => {
    const card = make('article', undefined, 'comparison-source');
    card.append(make('p', 'Passage ' + (slot === 0 ? 'A' : 'B'), 'eyebrow'));
    if (!source) {
      card.append(make('p', 'Open a passage in the reader and pin it here.'));
      return card;
    }
    const { passage, work, headings, locations } = source;
    card.append(make('h3', work.title),
      make('p', work.author + ' · ' + work.edition + ' · ' + work.language, 'meta'),
      make('p', passage.locator + ' · ' + passage.id, 'meta'));
    if (passage.role || passage.structure?.kind || passage.structure?.headingLevel) {
      card.append(make('p', 'Source classification: ' + [
        passage.role, passage.structure?.kind,
        passage.structure?.headingLevel ? 'heading level ' + passage.structure.headingLevel : ''
      ].filter(Boolean).join(' · '), 'meta'));
    }
    else card.append(make('p', 'No structural classification recorded; not verified teaching.', 'meta'));
    if (headings.length) card.append(make('p', 'Recorded heading context: ' + headings.map(heading => heading.text).join(' / '), 'meta'));
    card.append(make('blockquote', passage.text),
      make('p', work.sourceType + ' · ' + work.source, 'meta'),
      make('p', work.rights + ' · ' + work.rightsNotice, 'meta'));
    if (typeof passage.source?.url === 'string') card.append(make('p', 'Original source: ' + passage.source.url, 'meta'));
    if (typeof passage.source?.sha256 === 'string') card.append(make('p', 'Original SHA-256: ' + passage.source.sha256, 'meta'));
    for (const [label, value] of locations) card.append(make('p', label + ': ' + value, 'meta'));
    const actions = make('div', undefined, 'passage-navigation');
    actions.append(button('Open passage ' + (slot === 0 ? 'A' : 'B') + ' in reader', () => showPassage(passage)),
      button('Unpin ' + (slot === 0 ? 'A' : 'B'), () => {
        comparison = clearComparisonSlot(comparison, slot);
        renderComparison();
        if (byId('comparison-panel').hidden) byId('reader-title').focus();
        else byId('comparison-summary').focus();
      }));
    card.append(actions);
    return card;
  });
  byId('comparison-sources').replaceChildren(...columns);
  refreshComparisonControls();
}

function comparisonControls(passage) {
  const section = make('div', undefined, 'connection');
  const status = make('p', undefined, 'meta');
  status.setAttribute('role', 'status');
  const actions = make('div', undefined, 'passage-navigation');
  const labels = make('div', undefined, 'meta');
  for (const slot of [0, 1]) {
    const name = slot === 0 ? 'A' : 'B';
    actions.append(button('Pin / replace ' + name, () => {
      // Close the reading spread before a replacement so long quotations do not
      // shift the current reader down the page. The draft remains untouched.
      const wasOpen = byId('comparison-details').open;
      try {
        comparison = pinPassage(corpus, comparison, slot, passage.id);
        if (wasOpen) byId('comparison-details').open = false;
        renderComparison('Passage pinned to ' + name);
        status.textContent = 'Pinned to ' + name + '. Continue reading or view the comparison.';
      } catch (error) { status.textContent = error.message; }
    }));
  }
  actions.append(button('View comparison', () => {
    if (comparison.every(id => id === null)) {
      status.textContent = 'Pin a passage first.';
      return;
    }
    byId('comparison-details').open = true;
    byId('comparison-title').focus();
  }));
  section.append(make('h3', 'Compare passages'), make('p', 'Pin original passages from the same or different editions. Pins survive filters and notebook changes for this session.', 'meta'), labels, actions, status);
  refreshComparisonControls = () => {
    labels.replaceChildren(...[0, 1].map(slot => make('p', comparisonSlotLabel(corpus, comparison, slot))));
  };
  refreshComparisonControls();
  return section;
}

function showPassage(passage, evidence, mention, review, discardDraft = false) {
  if (!discardDraft && hasUnsavedDraft() && !window.confirm('Discard the unsaved review draft?')) return;
  hasUnsavedDraft = () => false;
  readerWorkId = passage.workId;
  updateReaderScope();
  const work = corpus.works.get(passage.workId);
  const excerpt = make('blockquote');
  if (evidence) excerpt.append(document.createTextNode(evidence.before), make('mark', evidence.quote), document.createTextNode(evidence.after));
  else if (review) excerpt.append(document.createTextNode(passage.text.slice(0, review.start)), make('mark', review.quote), document.createTextNode(passage.text.slice(review.end)));
  else if (mention) excerpt.append(document.createTextNode(passage.text.slice(0, mention.start)), make('mark', mention.quote), document.createTextNode(passage.text.slice(mention.end)));
  else excerpt.textContent = passage.text;
  const content = [
    make('h3', work.title), make('p', work.author + ' · ' + work.edition, 'meta'),
    make('p', passage.locator + ' · ' + passage.id + ' · ' + work.language, 'meta'),
    excerpt, make('p', work.sourceType + ' · ' + work.source, 'meta'), make('p', work.rights + ' · ' + work.rightsNotice, 'meta')
  ];
  if (review) {
    const label = corpus.concepts.get(review.conceptId).label;
    const description = review.targetConceptId === undefined ? 'Local user-reviewed association: ' + label
      : 'Local user-reviewed relationship: ' + label + ' → ' + review.relationshipLabel + ' → ' + corpus.concepts.get(review.targetConceptId).label;
    content.unshift(make('p', description, 'meta'), make('p', 'User rationale: ' + review.note),
      make('p', 'User interpretation of this source; not independently verified doctrine.', 'unreviewed'));
  }
  if (mention) content.unshift(make('p', mention.matchedTerms
    ? 'Unreviewed passage word match · matched terms: ' + mention.matchedTerms.join(', ') + '. Highlight shows the first matched content word.'
    : 'Terminology match (normalised spelling) · not a reviewed concept association', 'unreviewed'));
  const role = structuralRole(passage);
  if (role) content.unshift(make('p', role === 'publication' ? 'Publication matter · excluded from study search by default' : 'Contents entry · excluded from study search by default', 'meta'));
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
  content.push(navigation, comparisonControls(passage));
  if (corpus.studyVocabulary && isReviewablePassage(passage)) content.push(reviewEditor(passage, review));
  byId('passage').replaceChildren(...content);
  byId('reader-title').focus();
}

function reviewEditor(passage, openedReview) {
  const owner = corpus;
  const details = make('details', undefined, 'connection');
  details.open = Boolean(openedReview);
  const summary = make('summary', 'Review an association or relationship');
  const form = make('form', undefined, 'review-form');
  function field(label, control) {
    const wrapper = make('label', label);
    wrapper.append(control);
    form.append(wrapper);
  }
  const concept = make('select');
  const placeholder = make('option', 'Choose a concept');
  placeholder.value = '';
  concept.append(placeholder);
  for (const entry of owner.concepts.values()) {
    const option = make('option', entry.label);
    option.value = entry.id;
    concept.append(option);
  }
  concept.value = reviewConceptDefault(owner, { openedReview, selection, journeyId, journeyStep });
  const target = make('select');
  const association = make('option', 'None (single-concept association)');
  association.value = '';
  target.append(association);
  for (const entry of owner.concepts.values()) {
    const option = make('option', entry.label);
    option.value = entry.id;
    target.append(option);
  }
  target.value = openedReview?.targetConceptId || '';
  const label = make('input');
  label.type = 'text';
  label.maxLength = 120;
  label.placeholder = 'Describe the direction in your own words';
  const source = make('textarea');
  source.readOnly = true;
  source.rows = 6;
  source.value = passage.text;
  const note = make('textarea');
  note.rows = 3;
  note.maxLength = 1000;
  const checked = make('input');
  checked.type = 'checkbox';
  const status = make('p', undefined, 'meta');
  status.setAttribute('role', 'status');
  let baseline;
  let activeConcept;
  let activeTarget;
  let attestation;
  const claim = () => JSON.stringify([concept.value, target.value, label.value, source.selectionStart, source.selectionEnd, note.value]);
  const keyForSelection = () => reviewKey(concept.value, passage.id, target.value || undefined);
  const snapshot = () => ({ start: source.selectionStart, end: source.selectionEnd,
    label: label.value, note: note.value, checked: checked.checked });
  const draftChanged = () => JSON.stringify(snapshot()) !== baseline;
  checked.addEventListener('change', () => {
    attestation = checked.checked ? claim() : undefined;
  });
  const save = make('button', 'Save local review');
  save.type = 'submit';
  const remove = button('Remove saved review', () => {
    const key = keyForSelection();
    if (!reviews.has(key) || !window.confirm('Remove this saved local review and discard its current draft?')) return;
    reviews = new Map(reviews);
    reviews.delete(key);
    reviewsDirty = true;
    updateReviewStatus();
    if (inquiryOpen) showInquiry(false);
    else if (atlasOpen) showAtlas(false);
    else if (journeyId !== undefined) showJourneys(false);
    else if (selection) showConcept(selection, false);
    showPassage(passage, undefined, undefined, undefined, true);
  });
  function loadExisting() {
    const existing = reviews.get(keyForSelection());
    note.value = existing?.note || '';
    label.value = existing?.relationshipLabel || '';
    label.disabled = !target.value;
    checked.checked = false;
    attestation = undefined;
    activeConcept = concept.value;
    activeTarget = target.value;
    const displayOffset = offset => passage.text.slice(0, offset).replace(/\r\n?/g, '\n').length;
    source.setSelectionRange(existing ? displayOffset(existing.start) : 0, existing ? displayOffset(existing.end) : 0);
    remove.disabled = !existing;
    const recordType = target.value ? 'relationship' : 'association';
    save.textContent = (existing ? 'Update local ' : 'Save local ') + recordType;
    status.textContent = existing ? 'Saved locally. Confirm the original again to update.' : '';
    baseline = JSON.stringify(snapshot());
  }
  field('Concept (relationship starts here)', concept);
  field('Target concept (optional)', target);
  field('Directional relationship label (required for a relationship)', label);
  field('Select the supporting text below (up to 2000 characters)', source);
  field('Explain why the exact span supports this association or specific relationship; mere co-occurrence is not evidence.', note);
  field('I checked this span, context and specific association or relationship against the publisher original. ', checked);
  form.append(save, remove, status);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    const previous = reviews;
    const pending = JSON.stringify(snapshot());
    save.disabled = true;
    try {
      if (checked.checked && attestation !== claim()) {
        checked.checked = false;
        attestation = undefined;
        throw new Error('Claim, selection or rationale changed since confirmation. Check the original and confirm again.');
      }
      const span = sourceSelection(passage.text, source.selectionStart, source.selectionEnd);
      const pendingClaim = claim();
      const draft = { conceptId: concept.value, passageId: passage.id,
        ...span, note: note.value, checkedOriginal: checked.checked,
        ...(target.value ? { targetConceptId: target.value, relationshipLabel: label.value } : {}) };
      const record = await makeReview(owner, draft);
      if (corpus !== owner || !form.isConnected) return;
      if (reviews !== previous || claim() !== pendingClaim || JSON.stringify(snapshot()) !== pending) {
        throw new Error('Review changed during validation. Save again.');
      }
      const key = reviewKey(record.conceptId, record.passageId, record.targetConceptId);
      if (!reviews.has(key) && reviews.size >= REVIEW_LIMIT) throw new Error('Notebook limit reached. Export before starting another notebook.');
      const next = new Map(reviews).set(key, record);
      // Do not allow a notebook that the same application cannot export/reopen.
      serializeReviewNotebook(next);
      reviews = next;
      reviewsDirty = true;
      updateReviewStatus();
      // Saving a review while studying must not navigate away from the question.
      if (inquiryOpen) showInquiry(false);
      else if (journeyId !== undefined) showJourneys(false);
      else showConcept(record.conceptId, false);
      showPassage(passage, undefined, undefined, record, true);
    } catch (error) {
      if (form.isConnected) status.textContent = error.message;
    } finally { save.disabled = false; }
  });
  function changeConcepts() {
    if (draftChanged() && !window.confirm('Discard the unsaved draft for the previous concept selection?')) {
      concept.value = activeConcept;
      target.value = activeTarget;
      return;
    }
    loadExisting();
  }
  concept.addEventListener('change', changeConcepts);
  target.addEventListener('change', changeConcepts);
  details.append(summary, make('p', 'Private user assessment, not independent scholarly review. Check the original source before saving; no automatic relationships are created.', 'meta'), form);
  loadExisting();
  hasUnsavedDraft = () => form.isConnected && draftChanged();
  return details;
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

function chooseEdition(workId, conceptId) {
  byId('work-filter').value = workId;
  updateReaderScope();
  renderResults();
  showConcept(conceptId, false);
  // Keep the comparison open and restore focus to the selected row.
  const section = byId('graph').querySelector('.edition-evidence');
  if (section) {
    section.open = true;
    (section.querySelector('button[aria-current=true]') || section.querySelector('summary')).focus();
  }
}

function editionEvidenceSection(id) {
  const section = make('details', undefined, 'connection edition-evidence');
  section.append(make('summary', 'Compare editions'));
  const rows = editionEvidence(corpus, reviews, id, { includeStructural: byId('include-structural').checked });
  section.append(make('p', 'Across the open library, regardless of the active edition filter. Selecting an edition filters the index and explorer; an open reader passage and draft are retained. Counts are not measures of doctrinal importance.', 'meta'));
  const all = button('Explore all editions', () => chooseEdition('', id));
  if (!byId('work-filter').value) all.setAttribute('aria-current', 'true');
  section.append(all);
  if (!rows.length) {
    section.append(make('p', 'No mentions or local review records in this library.', 'meta'));
    return section;
  }
  const list = make('ul');
  for (const row of rows) {
    const item = make('li');
    const open = button(row.work.title + ' · ' + row.work.edition + ' · ' + row.work.id.slice(-8), () => chooseEdition(row.work.id, id));
    open.append(make('span', row.mentions + ' literal matches · ' + row.associations +
      ' local associations · ' + row.relationships + ' local relationships', 'result-preview'));
    if (byId('work-filter').value === row.work.id) open.setAttribute('aria-current', 'true');
    item.append(open);
    list.append(item);
  }
  section.append(list);
  return section;
}

function showInquiry(focus = true) {
  if (!corpus) return;
  atlasObserver?.disconnect();
  atlasObserver = undefined;
  inquiryOpen = true;
  atlasOpen = false;
  journeyId = undefined;
  selection = undefined;
  const graph = byId('graph');
  const form = make('form', undefined, 'inquiry-form');
  const label = make('label', 'What would you like to investigate?');
  const question = make('textarea');
  question.id = 'inquiry-question';
  question.rows = 3;
  question.maxLength = QUESTION_LIMIT;
  question.value = inquiryDraft;
  question.placeholder = 'e.g. What does the source say about Vairāgya?';
  label.htmlFor = question.id;
  const submit = make('button', 'Find source material');
  submit.type = 'submit';
  const draftStatus = make('p', inquiryDraftStatus(inquiryDraft, inquiryQuestion), 'meta');
  draftStatus.setAttribute('role', 'status');
  const clear = button('Clear question', () => {
    inquiryDraft = '';
    inquiryQuestion = undefined;
    question.value = '';
    draftStatus.textContent = '';
    results.replaceChildren();
    question.focus();
  });
  const results = make('section', undefined, 'inquiry-results');
  results.setAttribute('aria-label', 'Inquiry results');
  function run(moveFocus = false) {
    results.replaceChildren();
    if (inquiryQuestion === undefined) return;
    const heading = make('h3', 'Source candidates');
    heading.tabIndex = -1;
    results.append(heading, make('p', 'Question: ' + inquiryQuestion),
      make('p', 'Edition scope: ' + editionScope(corpus, byId('work-filter').value).label, 'meta'));
    let retrieved;
    try {
      retrieved = retrieveInquiry(corpus, reviews, inquiryQuestion, { workId: byId('work-filter').value });
    } catch (error) {
      results.append(make('p', error.message, 'unreviewed'));
      if (moveFocus) heading.focus();
      return;
    }
    const status = make('p', retrieved.status === 'no-terms'
      ? 'No usable search terms. Enter a specific concept or content word.'
      : retrieved.status === 'no-matches'
        ? 'Insufficient retrieved evidence: no candidates matched in this scope. This does not establish that the teaching is absent.'
        : 'No answer generated. These candidates may help investigate the question, but even exact word matches and local reviews do not establish that a source answers it.', 'unreviewed');
    status.setAttribute('role', 'status');
    results.append(status, make('p', 'Search terms: ' + (retrieved.terms.join(' · ') || 'None') +
      ' · ' + retrieved.scanned.toLocaleString() + ' eligible passages searched for text matches. Labelled contents and publication matter are excluded.', 'meta'));
    if (byId('work-filter').value) results.append(button('Search all editions', () => {
      byId('work-filter').value = '';
      updateReaderScope();
      renderResults();
      run(true);
    }));
    if (retrieved.concepts.length) {
      results.append(make('h3', 'Recognised vocabulary'));
      const concepts = make('ul');
      for (const { concept, via, querySpan } of retrieved.concepts) {
        const item = make('li');
        item.append(button(concept.label + ' · ' + via + ': ' + querySpan, () => showConcept(concept.id)));
        concepts.append(item);
      }
      results.append(concepts, make('p', 'Editorial aliases and glosses expand discovery, not philosophical equivalence.', 'meta'));
    }
    function evidenceList(title, count, records, detail, openRecord) {
      const group = make('details', undefined, 'connection inquiry-evidence');
      group.open = title.startsWith('Passage text matches') || records.length > 0;
      group.append(make('summary', title + ' · ' + count), make('p', 'Showing ' + records.length + ' of ' + count +
        (count > INQUIRY_RESULT_LIMIT ? ' · refine the question or edition to narrow the results' : ''), 'meta'));
      if (!records.length) { results.append(group); return; }
      const list = make('ul');
      for (const record of records) {
        const passage = record.passage || corpus.passages.get(record.passageId);
        const work = corpus.works.get(passage.workId);
        const item = make('li');
        const open = button(work.title + ' · ' + work.edition + ' · ' + passage.locator, () => openRecord(record, passage));
        open.append(make('span', detail(record), 'meta'));
        const preview = make('span', undefined, 'result-preview');
        const snippet = inquiryPreview(passage, record);
        preview.append(document.createTextNode(snippet.before), make('mark', snippet.quote), document.createTextNode(snippet.after));
        open.append(preview);
        item.append(open);
        // Each additional concept has its own inspectable exact source span.
        for (const span of (record.spans || []).slice(1)) {
          item.append(button('Inspect ' + corpus.concepts.get(span.conceptId).label + ' match', () => showPassage(passage, undefined, span)));
        }
        list.append(item);
      }
      group.append(list);
      results.append(group);
    }
    evidenceList('Passage text matches (' + retrieved.fullMatches + ' match all search terms)', retrieved.lexicalCount,
      retrieved.lexical, record => 'Unreviewed · matched ' + record.matchedTerms.length + '/' + retrieved.terms.length +
        ' terms: ' + record.matchedTerms.join(', '), (record, passage) => showPassage(passage, undefined, record));
    evidenceList('Vocabulary expansion matches', retrieved.expansionCount, retrieved.expanded,
      record => 'Unreviewed terminology · highlighted: ' + corpus.concepts.get(record.spans[0].conceptId).label +
        (record.spans.length > 1 ? ' · also matched: ' + record.spans.slice(1).map(span => corpus.concepts.get(span.conceptId).label).join(', ') : ''),
      (record, passage) => showPassage(passage, undefined, record));
    evidenceList('Private reviews involving recognised concepts', retrieved.reviewCount, retrieved.localReviews,
      record => journeyEvidenceLabel(corpus, record), (record, passage) => showPassage(passage, undefined, undefined, record));
    results.append(make('p', 'These lists may overlap. Review labels are user assessments, not independent scholarly verification. Open a passage to inspect its full text, attribution and surrounding context.', 'meta'));
    if (moveFocus) heading.focus();
  }
  question.addEventListener('input', () => {
    inquiryDraft = question.value;
    draftStatus.textContent = inquiryDraftStatus(inquiryDraft, inquiryQuestion);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    inquiryDraft = question.value;
    inquiryQuestion = inquiryDraft.trim();
    draftStatus.textContent = '';
    run(true);
  });
  const actions = make('div', undefined, 'passage-navigation');
  actions.append(submit, clear);
  form.append(label, question, actions, draftStatus);
  graph.replaceChildren(make('h3', 'Inquiry desk'),
    make('p', 'Search the open library with your own question. No AI, generated answers or network request. Word matching cannot interpret negation, compare doctrines or establish an answer.', 'meta'), form, results);
  run();
  if (focus) question.focus();
}

function showJourneys(focus = true) {
  if (!corpus?.studyVocabulary) return;
  atlasObserver?.disconnect();
  atlasObserver = undefined;
  inquiryOpen = false;
  atlasOpen = false;
  selection = undefined;
  const graph = byId('graph');
  const available = studyJourneys(corpus);
  const active = available.find(journey => journey.id === journeyId);
  graph.replaceChildren(make('h3', 'Reading journeys'),
    make('p', 'Editorial questions for source-led study, not teachings or prescribed spiritual stages. Read in any order and leave questions open.', 'meta'));
  const list = make('ul');
  for (const journey of available) {
    const item = make('li');
    const done = journeyProgress.get(journey.id)?.size || 0;
    const open = button(journey.title + ' · ' + done + '/' + journey.steps.length + ' marked read', () => {
      journeyId = journey.id;
      journeyStep = resumeJourneyStep(journey, journeyPositions);
      showJourneys();
    });
    if (active?.id === journey.id) open.setAttribute('aria-current', 'true');
    item.append(open);
    list.append(item);
  }
  graph.append(list);
  if (!active) {
    journeyId = '';
    graph.append(make('p', 'Choose a journey to begin. Progress is temporary and does not certify understanding.', 'meta'));
    if (focus) byId('explore-title').focus();
    return;
  }
  if (!Number.isInteger(journeyStep) || journeyStep < 0 || journeyStep >= active.steps.length) journeyStep = 0;
  journeyPositions.set(active.id, journeyStep);
  const step = active.steps[journeyStep];
  const concept = corpus.concepts.get(step.conceptId);
  const completed = journeyProgress.get(active.id) || new Set();
  const section = make('section', undefined, 'journey-step');
  const heading = make('h3', concept.label);
  heading.tabIndex = -1;
  const progress = make('p', 'Step ' + (journeyStep + 1) + ' of ' + active.steps.length + ' · ' + completed.size + ' personally marked read (all editions)', 'meta');
  progress.setAttribute('role', 'status');
  const steps = make('div', undefined, 'journey-steps');
  active.steps.forEach((entry, index) => {
    const open = button((index + 1) + '. ' + corpus.concepts.get(entry.conceptId).label + (completed.has(index) ? ' · Read' : ''), () => {
      journeyStep = index;
      showJourneys();
    });
    if (index === journeyStep) open.setAttribute('aria-current', 'step');
    steps.append(open);
  });
  section.append(progress, steps, heading, make('p', concept.gloss, 'meta'),
    make('p', 'Editorial study question', 'eyebrow'), make('p', step.prompt),
    make('p', 'Active edition scope: ' + editionScope(corpus, byId('work-filter').value).label + '. Labelled publication matter and contents are excluded from journeys.', 'meta'));
  const evidence = journeyEvidence(corpus, reviews, step.conceptId, { workId: byId('work-filter').value });
  const actions = make('div', undefined, 'passage-navigation');
  const previous = button('Previous step', () => { journeyStep--; showJourneys(); });
  previous.disabled = journeyStep === 0;
  const next = button('Next step', () => { journeyStep++; showJourneys(); });
  next.disabled = journeyStep === active.steps.length - 1;
  const mark = button(completed.has(journeyStep) ? 'Undo read mark' : 'Mark step read', () => {
    journeyProgress.set(active.id, setStepRead(active, completed, journeyStep, !completed.has(journeyStep)));
    showJourneys(false);
    byId('graph').querySelector('.journey-read-mark')?.focus();
  }, 'journey-read-mark');
  mark.setAttribute('aria-pressed', String(completed.has(journeyStep)));
  actions.append(previous, mark, next, button('Explore this concept', () => showConcept(step.conceptId)));
  section.append(actions, make('p', 'Read marks apply to the question across editions. They are not verified evidence or a measure of completion of the source material.', 'meta'));
  if (byId('work-filter').value) section.append(button('Search this question across all editions', () => {
    byId('work-filter').value = '';
    updateReaderScope();
    renderResults();
    showJourneys();
  }));
  const addEvidence = (title, records, openRecord, passageFor) => {
    section.append(make('h3', title), make('p', records.length + ' records in scope', 'meta'));
    const list = make('ul');
    const more = button('Show more ' + title.toLowerCase(), () => appendBatch(true));
    const count = make('p', undefined, 'meta');
    count.setAttribute('role', 'status');
    let shown = 0;
    function appendBatch(moveFocus = false) {
      const start = shown;
      for (const record of records.slice(shown, shown + 20)) {
        const passage = passageFor(record);
        const work = corpus.works.get(passage.workId);
        const item = make('li');
        const open = button(work.title + ' · ' + work.edition + ' · ' + passage.locator, () => openRecord(record, passage));
        open.append(make('span', journeyEvidenceLabel(corpus, record), 'meta'));
        const preview = make('span', undefined, 'result-preview');
        const start = Math.max(0, record.start - 55);
        const end = Math.min(passage.text.length, record.end + 90);
        preview.append(document.createTextNode((start ? '…' : '') + passage.text.slice(start, record.start)),
          make('mark', record.quote.slice(0, 160)), document.createTextNode(record.quote.length > 160 ? '…' : passage.text.slice(record.end, end) + (end < passage.text.length ? '…' : '')));
        open.append(preview);
        item.append(open);
        list.append(item);
      }
      shown = list.children.length;
      count.textContent = 'Showing ' + shown + ' of ' + records.length;
      more.hidden = shown === records.length;
      if (moveFocus) list.children[start]?.firstElementChild?.focus();
    }
    section.append(count, list, more);
    appendBatch();
  };
  if (!evidence.mentions.length && !evidence.associations.length && !evidence.relationships.length) {
    section.append(make('p', 'No candidate or reviewed records in this edition scope. Try another edition or leave the question unresolved. Absence of a match is not absence of a teaching.', 'unreviewed'));
  }
  section.append(make('p', 'Local reviews are user interpretations, not independently verified teachings. A terminology match alone establishes no association.', 'unreviewed'));
  addEvidence('Local associations', evidence.associations, (record, passage) => showPassage(passage, undefined, undefined, record), record => corpus.passages.get(record.passageId));
  addEvidence('Local relationships', evidence.relationships, (record, passage) => showPassage(passage, undefined, undefined, record), record => corpus.passages.get(record.passageId));
  addEvidence('Unreviewed terminology matches', evidence.mentions, (match, passage) => showPassage(passage, undefined, match), match => match.passage);
  section.append(make('p', 'Use the reader to check the original, pin passages for comparison, or record a private review. Read marks are personal navigation aids only.', 'meta'));
  graph.append(section);
  if (focus) heading.focus();
}

function showAtlas(focus = true) {
  if (!corpus?.studyVocabulary) return;
  atlasObserver?.disconnect();
  atlasObserver = undefined;
  inquiryOpen = false;
  atlasOpen = true;
  journeyId = undefined;
  selection = undefined;
  const graph = byId('graph');
  const overview = atlasOverview(corpus, reviews, { workId: byId('work-filter').value });
  const canvas = make('div', undefined, 'atlas-canvas');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  canvas.append(svg);
  const buttons = new Map();
  for (const concept of overview.concepts) {
    const open = button(concept.label, () => showConcept(concept.id), 'atlas-node');
    open.append(make('span', overview.associations.get(concept.id) + ' local associations', 'atlas-node-meta'));
    buttons.set(concept.id, open);
    canvas.append(open);
  }
  graph.replaceChildren(make('h3', 'Vocabulary atlas'),
    make('p', 'Active edition scope: ' + editionScope(corpus, byId('work-filter').value).label, 'meta'),
    make('p', 'Choose any concept to explore its source passages. Positions are an editorial catalogue, not a philosophical hierarchy.', 'meta'),
    make('p', 'Lines show only saved private relationship records in the active edition filter. Direction and evidence are listed below.', 'unreviewed'),
    canvas, make('h3', 'Saved directional connections'));
  if (!overview.pairs.length) graph.append(make('p', 'No local relationships yet. The vocabulary remains fully explorable.', 'meta'));
  for (const pair of overview.pairs) {
    const group = make('details', undefined, 'connection');
    const from = corpus.concepts.get(pair.from), to = corpus.concepts.get(pair.to);
    group.append(make('summary', from.label + ' → ' + to.label + ' · ' + pair.records.length + ' records'));
    for (const record of pair.records) {
      const passage = corpus.passages.get(record.passageId);
      const entry = make('div', undefined, 'connection');
      entry.append(make('p', record.relationshipLabel),
        make('p', corpus.works.get(passage.workId).title + ' · ' + passage.locator, 'meta'),
        button('Inspect source evidence', () => showPassage(passage, undefined, undefined, record)));
      group.append(entry);
    }
    graph.append(group);
  }
  // Grid controls size themselves to their content; measure the rendered
  // rectangles instead of squeezing text into a fixed aspect ratio.
  if (overview.pairs.length && typeof ResizeObserver === 'function') {
    const redraw = () => {
      if (!canvas.isConnected) return;
      const area = canvas.getBoundingClientRect();
      svg.replaceChildren();
      if (area.width < 320 || !area.height) return;
      svg.setAttribute('viewBox', '0 0 ' + area.width + ' ' + area.height);
      const bounds = new Map([...buttons].map(([id, element]) => {
        const rect = element.getBoundingClientRect();
        return [id, { left: rect.left - area.left, right: rect.right - area.left,
          top: rect.top - area.top, bottom: rect.bottom - area.top }];
      }));
      for (const guide of atlasGuides(overview.pairs, bounds, area.width)) {
        const path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', guide);
        svg.append(path);
      }
    };
    atlasObserver = new ResizeObserver(redraw);
    atlasObserver.observe(canvas);
    for (const element of buttons.values()) atlasObserver.observe(element);
    redraw();
  }
  if (focus) byId('explore-title').focus();
}

function showVocabularyConcept(id, focus) {
  const oldComparison = byId('graph').querySelector('.edition-evidence');
  const keepComparisonOpen = oldComparison?.dataset.conceptId === id && oldComparison.open;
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
  const mentionHeading = make('h3', 'Source mentions');
  graph.replaceChildren(make('h3', concept.label), make('p', concept.gloss),
    make('p', 'Active edition scope: ' + editionScope(corpus, byId('work-filter').value).label, 'meta'),
    make('p', 'Editorial search gloss · meanings depend on source and tradition.', 'meta'),
    make('p', concept.aliases.join(' · '), 'meta'),
    make('p', 'Unreviewed terminology matches · not a claim about doctrine or a verified relationship.', 'unreviewed'),
    mentionHeading,
    make('p', mentions.length.toLocaleString() + ' matching passages across ' + editions.size + ' editions. Respects the edition and structural filters.', 'meta'),
    status, list, more);
  const reviewed = [...reviews.values()].filter(record => record.targetConceptId === undefined && record.conceptId === id &&
    (!byId('work-filter').value || corpus.passages.get(record.passageId).workId === byId('work-filter').value));
  const reviewSection = make('section', undefined, 'connection');
  reviewSection.append(make('h3', 'Your reviewed associations'), make('p', reviewed.length + ' local user-reviewed passages; not independently verified.', 'meta'));
  const reviewedList = make('ul');
  for (const record of reviewed) {
    const passage = corpus.passages.get(record.passageId);
    const item = make('li');
    const open = button(corpus.works.get(passage.workId).title + ' · ' + passage.locator, () => showPassage(passage, undefined, undefined, record));
    open.append(make('span', record.quote.slice(0, 160) + (record.quote.length > 160 ? '…' : ''), 'result-preview'));
    item.append(open);
    reviewedList.append(item);
  }
  reviewSection.append(reviewedList);
  graph.insertBefore(reviewSection, mentionHeading);
  graph.insertBefore(privateRelationshipSection(id), reviewSection);
  const comparison = editionEvidenceSection(id);
  comparison.dataset.conceptId = id;
  comparison.open = Boolean(keepComparisonOpen);
  graph.insertBefore(comparison, mentionHeading);
  if (!mentions.length) graph.append(make('p', 'No literal matches in the selected material. Other expressions or translations may still discuss this concept.'));
  appendBatch();
  if (focus) byId('explore-title').focus();
}

function focusedMap(concept, incoming, outgoing, ariaLabel = 'Focused concept map') {
  const map = make('div', undefined, 'map');
  map.setAttribute('role', 'group');
  map.setAttribute('aria-label', ariaLabel);
  const column = (edges, direction) => {
    const div = make('div', undefined, 'map-column ' + direction);
    div.append(make('p', direction === 'incoming' ? 'Incoming →' : '→ Outgoing'));
    for (const edge of edges.slice(0, 4)) {
      const other = corpus.concepts.get(direction === 'incoming' ? edge.from : edge.to);
      div.append(button(other.label + (edge.status === 'unreviewed' ? ' (unreviewed)' : '') + (edge.evidenceCount > 1 ? ' (' + edge.evidenceCount + ' records)' : ''), () => showConcept(other.id), 'node'));
    }
    if (!edges.length) div.append(make('p', 'None'));
    if (edges.length > 4) div.append(make('p', '+' + (edges.length - 4) + ' below'));
    return div;
  };
  map.append(column(incoming, 'incoming'), make('div', concept.label, 'focus-node'), column(outgoing, 'outgoing'));
  return map;
}

function privateRelationshipSection(id) {
  const section = make('section', undefined, 'connection');
  const { incoming, outgoing } = reviewedConnections(corpus, reviews, id, { workId: byId('work-filter').value });
  const edges = [...incoming, ...outgoing];
  section.append(make('h3', 'Your reviewed relationships'),
    make('p', 'Private user interpretations with explicit source evidence. Not independently verified or automatically inferred.', 'unreviewed'));
  if (!edges.length) {
    section.append(make('p', 'No local relationships in the selected editions. Review a supporting passage to record one.', 'meta'));
    return section;
  }
  section.append(focusedMap(corpus.concepts.get(id), relationshipNeighbours(incoming), relationshipNeighbours(outgoing), 'Local user-reviewed concept map'));
  section.append(make('p', 'The map groups repeated neighbours by direction. Every saved relationship and source remains listed below; counts are records, not independent corroboration.', 'meta'));
  for (const record of edges) {
    const passage = corpus.passages.get(record.passageId);
    const item = make('div', undefined, 'connection');
    const neighbour = corpus.concepts.get(record.conceptId === id ? record.targetConceptId : record.conceptId);
    item.append(make('p', corpus.concepts.get(record.conceptId).label + ' → ' +
      record.relationshipLabel + ' → ' + corpus.concepts.get(record.targetConceptId).label),
      make('p', corpus.works.get(passage.workId).title + ' · ' + passage.locator, 'meta'),
      button('Explore ' + neighbour.label, () => showConcept(neighbour.id)),
      button('Inspect local relationship evidence', () => showPassage(passage, undefined, undefined, record)));
    section.append(item);
  }
  return section;
}

function showConcept(id, focus = true) {
  inquiryOpen = false;
  journeyId = undefined;
  atlasObserver?.disconnect();
  atlasObserver = undefined;
  atlasOpen = false;
  selection = id;
  if (corpus.studyVocabulary) return showVocabularyConcept(id, focus);
  const { concept, incoming, outgoing, passages } = conceptContext(corpus, id);
  const graph = byId('graph');
  const map = focusedMap(concept, incoming, outgoing);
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
  if (!confirmReviewReplacement()) throw new Error('Import cancelled; export the private notebook first.');
  corpus = withStudyVocabulary(validated);
  inquiryOpen = false;
  inquiryDraft = '';
  inquiryQuestion = undefined;
  byId('open-inquiry').hidden = false;
  comparison = emptyComparison();
  refreshComparisonControls = () => {};
  renderComparison();
  notebookRequest++;
  reviews = new Map();
  reviewsDirty = false;
  hasUnsavedDraft = () => false;
  byId('review-tools').hidden = !corpus.studyVocabulary;
  byId('open-atlas').hidden = !corpus.studyVocabulary;
  byId('open-journeys').hidden = !corpus.studyVocabulary;
  journeyId = undefined;
  journeyStep = 0;
  journeyProgress = new Map();
  journeyPositions = new Map();
  atlasObserver?.disconnect();
  atlasObserver = undefined;
  atlasOpen = false;
  updateReviewStatus();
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
  const structuralCount = [...corpus.passages.values()].filter(structuralRole).length;
  byId('structural-status').textContent = structuralCount
    ? structuralCount.toLocaleString() + ' publication/contents blocks identified; hidden from study search by default.'
    : 'No structural blocks labelled. Older packs require recompilation; unclassified text is not verified teaching.';
  filter.disabled = corpus.works.size < 2;
  byId('query').value = '';
  readerWorkId = undefined;
  updateReaderScope();
  byId('passage').replaceChildren(make('p', 'Select a passage or inspect a relationship.'));
  renderResults();
  if (corpus.studyVocabulary) {
    // Overview uses review records only; no full-corpus terminology scan on import.
    showAtlas(false);
  } else if (corpus.concepts.size) showConcept(corpus.concepts.has(selection) ? selection : corpus.concepts.keys().next().value, false);
  else {
    selection = undefined;
    byId('graph').replaceChildren(make('p', 'No reviewed concept index has been built for this corpus yet. Search and read the source passages.'));
  }
}
byId('export-reviews').addEventListener('click', () => {
  if (!corpus?.studyVocabulary) return;
  let blob;
  try {
    blob = new Blob([serializeReviewNotebook(reviews)], { type: 'application/json' });
  } catch (error) {
    updateReviewStatus('Notebook could not be exported.');
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  link.download = 'crossleaf-private-reviews.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  // A browser download request is not proof that the file was saved.
  updateReviewStatus('Export requested. Verify the download and store it outside Git.');
});
byId('import-reviews').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !corpus?.studyVocabulary) return;
  const owner = corpus;
  const previous = reviews;
  const request = ++notebookRequest;
  try {
    if (file.size > REVIEW_FILE_LIMIT) throw new Error('Review notebook exceeds 10 MiB.');
    const validated = await readReviewNotebook(owner, JSON.parse(await file.text()));
    if (corpus !== owner || request !== notebookRequest) return;
    if (reviews !== previous) { updateReviewStatus('Notebook import cancelled because local reviews changed.'); return; }
    if (!confirmReviewReplacement()) return;
    reviews = validated;
    reviewsDirty = false;
    hasUnsavedDraft = () => false;
    updateReviewStatus('Private notebook loaded.');
    readerWorkId = undefined;
    refreshComparisonControls = () => {};
    updateReaderScope();
    byId('passage').replaceChildren(make('p', 'Open a passage to inspect or update its review.'));
    if (inquiryOpen) showInquiry(false);
    else if (atlasOpen) showAtlas(false);
    else if (journeyId !== undefined) showJourneys(false);
    else if (selection) showConcept(selection, false);
  } catch (error) {
    if (corpus === owner && request === notebookRequest) updateReviewStatus('Notebook rejected; previous reviews unchanged.');
  }
});

byId('open-inquiry').addEventListener('click', () => showInquiry());
byId('open-atlas').addEventListener('click', () => showAtlas());
byId('open-journeys').addEventListener('click', () => { journeyId = ''; showJourneys(); });
byId('query').addEventListener('input', () => { if (corpus) renderResults(); });
function refreshFilters() {
  if (!corpus) return;
  updateReaderScope();
  renderResults();
  if (inquiryOpen) showInquiry(false);
  else if (atlasOpen) showAtlas(false);
  else if (journeyId !== undefined) showJourneys(false);
  else if (corpus.studyVocabulary && selection) showConcept(selection, false);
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
byId('open-remote').addEventListener('submit', async event => {
  event.preventDefault();
  const signal = beginImport();
  const key = byId('remote-key').value.trim();
  byId('remote-key').value = '';
  byId('error').textContent = '';
  byId('progress').textContent = 'Verifying remote library packs…';
  try {
    const { corpus: validated, release, collection } = await loadRemoteContent(key, { signal });
    if (!signal.aborted) {
      const label = collection === 'synthetic' ? 'Synthetic remote pilot' : 'Authorised remote library';
      showCorpus(validated, label + ' · release ' + release.slice(0, 12) + ' · ' + validated.works.size + ' editions.');
    }
  } catch (error) {
    if (!signal.aborted) byId('error').textContent = 'Remote library import failed. ' + error.message;
  } finally {
    if (!signal.aborted) byId('progress').textContent = '';
  }
});
try {
  const response = await fetch('./demo.json');
  if (!response.ok) throw new Error('Demo could not load (HTTP ' + response.status + ')');
  const demo = await response.json();
  if (!corpus) {
    // A late fallback can supply the first corpus without clearing an import failure.
    const importError = byId('error').textContent;
    loadCorpus(demo, true);
    byId('error').textContent = importError;
  }
} catch (error) {
  if (!corpus && !byId('error').textContent) {
    byId('error').textContent = error.message + '. Serve this directory over local HTTP or open a local corpus.';
  }
}
