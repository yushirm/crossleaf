import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateCorpus, searchCorpus, connectionsFor, evidenceFor, assertPublicCorpus} from "./model.mjs";

const fixture = JSON.parse(readFileSync(new URL("./demo.json", import.meta.url), "utf8"));
const copy = () => structuredClone(fixture);

test("demo is valid and documented as redistributable", () => {
  assert.equal(assertPublicCorpus(fixture), fixture);
});
test("search handles aliases, diacritics, titles and empty queries", () => {
  assert.equal(searchCorpus(fixture, "abhyasa").concepts[0].id, "practice");
  assert.equal(searchCorpus(fixture, "regular practice").passages.length, 1);
  assert.equal(searchCorpus(fixture, "practice notebook").passages.length, 3);
  assert.equal(searchCorpus(fixture, "").passages.length, 3);
});
test("reviewed connection resolves to its exact source span", () => {
  const relationship = connectionsFor(fixture, "practice")[0];
  const {passage, edition, start, end} = evidenceFor(fixture, relationship);
  assert.equal(passage.text.slice(start, end), relationship.quote);
  assert.equal(edition.id, "demo");
});
test("valid co-occurrence without support is excluded", () => {
  assert.equal(connectionsFor(fixture, "dispassion").length, 0);
  assert.doesNotThrow(() => validateCorpus(fixture));
});
test("bad spans, missing references and duplicate IDs fail validation", () => {
  let invalid = copy(); invalid.relationships[0].start++;
  assert.throws(() => validateCorpus(invalid), /Invalid evidence span/);
  invalid = copy(); invalid.relationships[0].to = "missing";
  assert.throws(() => validateCorpus(invalid), /endpoints/);
  invalid = copy(); invalid.passages.push(invalid.passages[0]);
  assert.throws(() => validateCorpus(invalid), /Duplicate passage/);
  invalid = copy(); invalid.passages[0].editionId = "missing";
  assert.throws(() => validateCorpus(invalid), /Unknown edition/);
});
test("pending, unknown and restricted material stays local", () => {
  for (const rights of ["pending","unknown","restricted"]) {
    const local = copy(); local.editions[0].rights = rights;
    assert.doesNotThrow(() => validateCorpus(local));
    assert.throws(() => assertPublicCorpus(local), /redistribution rights/);
  }
});
