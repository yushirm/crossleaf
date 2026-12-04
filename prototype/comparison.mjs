// Session-only reading selection. Store IDs, not copied text or review status.
export const emptyComparison = () => [null, null];

export function pinPassage(corpus, slots, slot, passageId) {
  if (slot !== 0 && slot !== 1) throw new Error('Invalid comparison slot');
  if (!corpus.passages.has(passageId)) throw new Error('Unknown comparison passage');
  if (slots[1 - slot] === passageId) throw new Error('This passage is already in the other comparison slot.');
  return slots.map((id, index) => index === slot ? passageId : id);
}

export function clearComparisonSlot(slots, slot) {
  if (slot !== 0 && slot !== 1) throw new Error('Invalid comparison slot');
  return slots.map((id, index) => index === slot ? null : id);
}

export function comparisonSources(corpus, slots) {
  return slots.map(id => {
    if (id === null) return null;
    const passage = corpus.passages.get(id);
    const work = passage && corpus.works.get(passage.workId);
    if (!work) throw new Error('Comparison passage is not in the open corpus');
    const headings = (passage.structure?.headings ?? []).map(id => corpus.passages.get(id));
    return { passage, work, headings };
  });
}
