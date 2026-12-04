// Session-only reading selection. Store IDs, not copied text or review status.
export const emptyComparison = () => [null, null];

function validateSlots(slots) {
  if (!Array.isArray(slots) || slots.length !== 2 ||
      ![0, 1].every(index => slots[index] === null || (typeof slots[index] === 'string' && slots[index].trim())) ||
      (slots[0] !== null && slots[0] === slots[1])) throw new Error('Invalid comparison selection');
}

export function pinPassage(corpus, slots, slot, passageId) {
  validateSlots(slots);
  if (slot !== 0 && slot !== 1) throw new Error('Invalid comparison slot');
  if (!corpus.passages.has(passageId)) throw new Error('Unknown comparison passage');
  if (slots[1 - slot] === passageId) throw new Error('This passage is already in the other comparison slot.');
  return slots.map((id, index) => index === slot ? passageId : id);
}

export function clearComparisonSlot(slots, slot) {
  validateSlots(slots);
  if (slot !== 0 && slot !== 1) throw new Error('Invalid comparison slot');
  return slots.map((id, index) => index === slot ? null : id);
}

export function comparisonSources(corpus, slots) {
  validateSlots(slots);
  return slots.map(id => {
    if (id === null) return null;
    const passage = corpus.passages.get(id);
    const work = passage && corpus.works.get(passage.workId);
    if (!work) throw new Error('Comparison passage is not in the open corpus');
    const headings = (passage.structure?.headings ?? []).map(id => corpus.passages.get(id));
    if (headings.some(heading => !heading || heading.workId !== passage.workId)) throw new Error('Invalid comparison heading context');
    return { passage, work, headings, locations: sourceLocations(passage) };
  });
}

// Version-1 generic packs do not validate optional source metadata. Display
// recognised scalar fields only; do not coerce untrusted objects into strings.
export function sourceLocations(passage) {
  const source = passage.source;
  const locations = [];
  if (typeof source?.fileId === 'string' && source.fileId.trim()) locations.push(['File ID', source.fileId]);
  if (typeof source?.member === 'string' && source.member.trim()) locations.push(['Archive member', source.member]);
  for (const [field, label] of [['page', 'Page'], ['block', 'Block']]) {
    if (Number.isInteger(source?.[field]) && source[field] > 0) locations.push([label, String(source[field])]);
  }
  return locations;
}

export function comparisonSlotLabel(corpus, slots, slot) {
  if (slot !== 0 && slot !== 1) throw new Error('Invalid comparison slot');
  const source = comparisonSources(corpus, slots)[slot];
  const name = slot === 0 ? 'A' : 'B';
  return name + ': ' + (source ? source.work.title + ' · ' + source.passage.locator : 'Empty');
}
