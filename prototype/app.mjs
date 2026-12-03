import {validateCorpus, searchCorpus, connectionsFor, evidenceFor, assertPublicCorpus} from "./model.mjs";

const byId = id => document.getElementById(id);
const create = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
function button(label, action) {
  const element = create("button", label);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}
let corpus;
let demo;
function status(message, error = false) {
  byId("status").textContent = message;
  byId("status").className = error ? "error" : "";
}
function loadCorpus(candidate) {
  validateCorpus(candidate);
  corpus = candidate;
  byId("corpus-title").textContent = corpus.title;
  byId("search").value = "";
  renderSearch();
  showConcept(corpus.concepts[0].id);
  showPassage(corpus.passages[0]);
  status(`${corpus.editions.length} editions · ${corpus.passages.length} passages · ${corpus.concepts.length} concepts. Imported content and review labels are supplied by the corpus.`);
}
function renderSearch() {
  const result = searchCorpus(corpus, byId("search").value);
  for (const [id, records, label, action] of [
    ["concepts", result.concepts, c => c.label, c => showConcept(c.id)],
    ["passages", result.passages, p => `${corpus.editions.find(e => e.id === p.editionId).title} · ${p.locator}`, p => showPassage(p)]
  ]) {
    const list = byId(id);
    list.replaceChildren();
    if (!records.length) list.append(create("li", "No matches."));
    for (const record of records) {
      const item = create("li");
      item.append(button(label(record), () => action(record)));
      list.append(item);
    }
  }
}
function showConcept(id) {
  const concept = corpus.concepts.find(c => c.id === id);
  const graph = byId("graph");
  graph.replaceChildren(create("div", concept.label, "focus"));
  const branches = create("ul", undefined, "branches");
  const connections = connectionsFor(corpus, id);
  if (!connections.length) branches.append(create("li", "No reviewed connections."));
  for (const r of connections) {
    const other = corpus.concepts.find(c => c.id === (r.from === id ? r.to : r.from));
    const from = corpus.concepts.find(c => c.id === r.from).label;
    const to = corpus.concepts.find(c => c.id === r.to).label;
    const item = create("li");
    item.append(create("div", `${from} → ${r.label} → ${to}`, "relation-label"),
      button(other.label, () => showConcept(other.id)),
      button("Inspect evidence", () => showRelationship(r)));
    branches.append(item);
  }
  graph.append(branches);
}
function showRelationship(r) {
  const evidence = evidenceFor(corpus, r);
  showPassage(evidence.passage, r);
}
function showPassage(p, relationship) {
  const edition = corpus.editions.find(e => e.id === p.editionId);
  const reader = byId("reader");
  const article = create("article");
  article.append(create("h3", edition.title), create("p", p.locator, "eyebrow"));
  if (relationship) {
    article.append(create("p", `Relationship: ${relationship.label}. Review rationale: ${relationship.reviewNote}`, "muted"));
  }
  const paragraph = create("p");
  if (relationship) {
    paragraph.append(document.createTextNode(p.text.slice(0, relationship.start)),
      create("mark", p.text.slice(relationship.start, relationship.end)),
      document.createTextNode(p.text.slice(relationship.end)));
  } else paragraph.textContent = p.text;
  article.append(paragraph);
  const details = create("dl");
  for (const [label, value] of [["Author",edition.author],["Edition",edition.edition],["Language",edition.language],["Source type",edition.kind],["Origin",edition.source],["Rights status",edition.rights],["Rights notice",edition.rightsNote]]) {
    details.append(create("dt", label), create("dd", value));
  }
  article.append(details);
  reader.replaceChildren(article);
}
byId("search").addEventListener("input", () => { if (corpus) renderSearch(); });
byId("import").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error("The prototype accepts JSON files up to 5 MiB.");
    loadCorpus(JSON.parse(await file.text()));
  } catch (error) { status(`Import failed: ${error.message}. Existing collection retained.`, true); }
  finally { event.target.value = ""; }
});
byId("reset").addEventListener("click", () => { if (demo) loadCorpus(demo); });
try {
  const response = await fetch("./demo.json");
  if (!response.ok) throw new Error(`Demo fetch failed: ${response.status}`);
  demo = assertPublicCorpus(await response.json());
  if (!corpus) loadCorpus(demo);
} catch (error) { if (!corpus) status(`Could not open demonstration: ${error.message}. Open a local corpus instead.`, true); }
